# Строит src-tauri/models/htdemucs.onnx: граф HTDemucs (ONNX) со ссылками на веса внутри исходного
# файла автора 955717e8.safetensors. Сами веса не меняются и в Glow не лежат: их качает пользователь.
# Модель: Alexandre Défossez, https://huggingface.co/adefossez/HTDemucs, код Demucs — MIT.
# Преобразование Фурье остаётся в Rust (audio/parts.rs): граф получает волну и спектр.
# Нужен один раз, при смене модели:
#   pip install torch onnx safetensors einops julius onnxruntime; код demucs 4.0.1 — в PYTHONPATH
#   python scripts/demucs-onnx.py 955717e8.safetensors src-tauri/models/htdemucs.onnx
import json, struct, sys, types
from fractions import Fraction
import torch, onnx
from onnx import TensorProto as TP, helper as H

for name in ('openunmix', 'openunmix.filtering', 'dora', 'dora.log'):  # в работе модели не участвуют
    m = types.ModuleType(name); m.wiener = m.fatal = m.bold = None; sys.modules.setdefault(name, m)
from demucs.htdemucs import HTDemucs
from safetensors.torch import load_file

W, OUT = sys.argv[1], sys.argv[2]
with open(W, 'rb') as f:
    n = struct.unpack('<Q', f.read(8))[0]
    head = json.loads(f.read(n))
base = 8 + n
kw = json.loads(head['__metadata__']['kwargs'])
kw['segment'] = Fraction(kw['segment']['numerator'], kw['segment']['denominator'])
net = HTDemucs(**kw)
net.load_state_dict({k: v.float() for k, v in load_file(W).items()})
net.eval()
torch.backends.mha.set_fastpath_enabled(False)
LEN, FR, T = int(net.segment * net.samplerate), 2048, 336


class Core(torch.nn.Module):
    """Сеть без преобразования Фурье: волна и спектр → волна и спектр ударных, баса и голоса."""
    def __init__(s):
        super().__init__(); s.net = net

    def forward(s, mix, mag):
        n = s.net; got = {}
        n._spec = lambda x: None
        n._magnitude = lambda z: mag
        n._mask = lambda z, x: got.setdefault('x', x)
        n._ispec = lambda z, length=None, scale=0: torch.zeros(1)
        xt = n(mix)
        i = torch.tensor([0, 1, 3])
        return got['x'].index_select(1, i), xt.index_select(1, i)


core = Core()
mix, mag = torch.randn(1, 2, LEN) * 0.1, torch.randn(1, 4, FR, T) * 0.1
with torch.no_grad():
    want = core(mix, mag)
    torch.onnx.export(core, (mix, mag), '/tmp/demucs-full.onnx', opset_version=17, dynamo=False, do_constant_folding=False,
                      input_names=['mix', 'mag'], output_names=['x', 'xt'])
g = onnx.load('/tmp/demucs-full.onnx')


def fold(g, feed):
    """Всё, что зависит только от размеров, — числами: так сеть целиком ложится на видеокарту."""
    import numpy as np, onnxruntime as ort
    from onnx import numpy_helper as N
    live = {i.name for i in g.graph.input} | {t.name for t in g.graph.initializer}
    dead = []
    for x in g.graph.node:
        if x.op_type != 'Shape' and any(i in live for i in x.input): live.update(x.output)
        else: dead.append(x)
    names = {o for x in dead for o in x.output}
    need = sorted({i for x in g.graph.node if x not in dead for i in x.input if i in names})
    h = onnx.ModelProto(); h.CopyFrom(g)
    h.graph.output.extend(onnx.ValueInfoProto(name=n) for n in need)
    o = ort.SessionOptions(); o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    vals = ort.InferenceSession(h.SerializeToString(), o).run(need, feed)
    for x in dead: g.graph.node.remove(x)
    extra = []
    for name, v in zip(need, vals):
        big = v.nbytes > 300_000
        if big and v.shape[1] == T * 8:  # место во времени и по частоте: каждая половина каналов — от своего
            c = v.shape[2] // 2; q = v.reshape(1, T, 8, c * 2)
            a, b = q[:, :, :1, :c], q[:, :1, :, c:]
            assert (np.broadcast_to(a, (1, T, 8, c)) == q[..., :c]).all() and (np.broadcast_to(b, (1, T, 8, c)) == q[..., c:]).all()
            for k, t in (('a', a), ('b', b), ('s', np.array([1, T, 8, c])), ('r', np.array(v.shape))):
                g.graph.initializer.append(N.from_array(np.ascontiguousarray(t), name + k))
            extra += [H.make_node('Expand', [name + k, name + 's'], [name + k + 'e']) for k in 'ab']
            extra += [H.make_node('Concat', [name + 'ae', name + 'be'], [name + 'z'], axis=3), H.make_node('Reshape', [name + 'z', name + 'r'], [name])]
        elif big:  # место в волне: косинус и синус от места, умноженного на частоту
            _, t, c = v.shape; c //= 2
            pos = np.arange(t, dtype=np.float32)[None, :, None]
            fr = (1 / 10000.0 ** (np.arange(c) / (c - 1))).astype(np.float32)[None, None]
            assert np.abs(np.concatenate([np.cos(pos * fr), np.sin(pos * fr)], -1) - v).max() < 1e-3
            g.graph.initializer.extend([N.from_array(pos, name + 'p'), N.from_array(fr, name + 'f')])
            extra += [H.make_node('Mul', [name + 'p', name + 'f'], [name + 'm']), H.make_node('Cos', [name + 'm'], [name + 'c']),
                      H.make_node('Sin', [name + 'm'], [name + 'n']), H.make_node('Concat', [name + 'c', name + 'n'], [name], axis=2)]
        else: g.graph.initializer.append(N.from_array(v, name))
    rest = list(g.graph.node); del g.graph.node[:]; g.graph.node.extend(extra + rest)


fold(g, {'mix': mix.numpy(), 'mag': mag.numpy()})
casts, used = [], 0
for t in list(g.graph.initializer):
    k = t.name.removeprefix('net.')
    if k not in head:
        assert len(t.raw_data) < 400_000, t.name
        continue
    e = head[k]; assert e['dtype'] == 'F16' and list(t.dims) == e['shape'], t.name
    a, b = e['data_offsets']
    p = TP(name=t.name + '.h', data_type=TP.FLOAT16, data_location=TP.EXTERNAL); p.dims.extend(e['shape'])
    for key, v in (('location', '955717e8.safetensors'), ('offset', base + a), ('length', b - a)):
        x = p.external_data.add(); x.key, x.value = key, str(v)
    g.graph.initializer.remove(t); g.graph.initializer.append(p)
    casts.append(H.make_node('Cast', [p.name], [t.name], to=TP.FLOAT, name='w_' + k)); used += 1
nodes = casts + list(g.graph.node)
del g.graph.node[:]; g.graph.node.extend(nodes)
for x in g.graph.node: x.doc_string = ''
onnx.save(g, OUT)
print('весов', used, 'узлов', len(nodes), 'кадров', LEN)
torch.save((mix, mag, want), '/tmp/demucs-want.pt')
