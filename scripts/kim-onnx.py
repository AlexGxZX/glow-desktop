# Строит src-tauri/models/kim-melband.onnx: граф Kim Mel-Band RoFormer (ONNX) со ссылками на веса
# внутри исходного MelBandRoformer.ckpt. Сами веса не меняются: полная точность, никакой конвертации.
# Модель: Kimberley Jensen, MIT, https://huggingface.co/KimberleyJSN/melbandroformer
# Нужен один раз, при смене модели:
#   pip install torch onnx librosa numpy
#   python scripts/kim-onnx.py MelBandRoformer.ckpt src-tauri/models/kim-melband.onnx
import torch, zipfile, struct, json, sys, numpy as np, onnx, librosa
from onnx import helper as H, TensorProto as TP, numpy_helper as NH
CK, OUT = sys.argv[1], sys.argv[2]
T, DIM, HEADS, DH, NB, GROUP = 801, 384, 8, 64, 60, 5
FG = 267  # доля времени в слое по частотам
z = zipfile.ZipFile(CK)
sd = torch.load(CK, map_location='cpu', weights_only=True, mmap=True)
if 'state_dict' in sd: sd = sd['state_dict']
sizes = {}
f = open(CK, 'rb')
base = None
ent = {}
for i in z.infolist():
    assert i.compress_type == 0
    f.seek(i.header_offset); h = f.read(30)
    n, e = struct.unpack('<HH', h[26:30]); ent[i.filename] = (i.header_offset + 30 + n + e, i.file_size)
# тензор -> запись архива: через pickle с перехватом persistent_id
import pickle, collections
class Up(pickle.Unpickler):
    def persistent_load(s, pid): return ('S', pid[2])
    def find_class(s, m, n):
        if n == '_rebuild_tensor_v2': return lambda st, off, size, stride, *a: (st[1], off, tuple(size), tuple(stride))
        if n == '_rebuild_parameter': return lambda t, *a: t
        if n == 'OrderedDict': return collections.OrderedDict
        return lambda *a, **k: (n,)
pk = [n for n in ent if n.endswith('data.pkl')][0]; root = pk[:-8]
idx = Up(z.open(pk)).load()
if 'state_dict' in idx: idx = idx['state_dict']
nodes, inits, used = [], [], {}
def W(k):
    if k in used: return k
    key, off, size, stride = idx[k]
    t = sd[k]; assert t.dtype == torch.float32, (k, t.dtype)
    assert t.is_contiguous()
    o, sz = ent[f'{root}data/{key}']; o += off * 4; n = t.numel() * 4
    f.seek(o); assert f.read(16) == t.reshape(-1)[:4].numpy().tobytes()[:16]
    p = TP(); p.name = k; p.data_type = TP.FLOAT; p.dims.extend(size); p.data_location = TP.EXTERNAL
    for a, b in (('location', 'MelBandRoformer.ckpt'), ('offset', str(o)), ('length', str(n))):
        e = p.external_data.add(); e.key = a; e.value = b
    inits.append(p); used[k] = 1; return k
cnt = 0
consts = {}
def C(v, t=np.float32):
    a = np.asarray(v, dtype=t); k = (a.tobytes(), a.shape, str(a.dtype))
    if k not in consts:
        consts[k] = f'c{len(consts)}'; inits.append(NH.from_array(a, consts[k]))
    return consts[k]
def I(*v): return C(list(v), np.int64)
def N(op, *i, n=1, **a):
    global cnt; cnt += 1
    o = [f'n{cnt}_{j}' if n > 1 else f'n{cnt}' for j in range(n)]
    nodes.append(H.make_node(op, list(i), o, name=f'{op}_{cnt}', **a)); return o[0] if n == 1 else o
def lin(x, p, bias=True):
    # Gemm с transB берёт веса прямо из файла: Transpose держал бы в памяти их вторую копию.
    return N('Gemm', x, W(p + '.weight'), *([W(p + '.bias')] if bias else []), transB=1)
def norm(x, p, d):
    l = N('Max', N('ReduceL2', x, I(-1), keepdims=1), C(1e-12))
    return N('Mul', N('Mul', N('Div', x, l), C(d ** .5)), W(p + '.gamma'))
def rot(L, freqs):
    a = np.outer(np.arange(L, dtype=np.float64), freqs.astype(np.float64)); a = np.repeat(a, 2, 1)
    return C(np.cos(a).astype(np.float32)), C(np.sin(a).astype(np.float32))
SW = None
def rope(q, L, B, fr):
    c, s = rot(L, fr)
    r = N('Reshape', q, I(B, HEADS, L, DH // 2, 2))
    a, b = N('Split', r, I(1, 1), n=2, axis=-1)
    rh = N('Reshape', N('Concat', N('Neg', b), a, axis=-1), I(B, HEADS, L, DH))
    return N('Add', N('Mul', q, c), N('Mul', rh, s))
def attn(x, p, B, L):
    x = norm(x, p + '.norm', DIM)
    x = N('Reshape', x, I(B * L, DIM))
    qkv = N('Reshape', lin(x, p + '.to_qkv', bias=False), I(B, L, 3, HEADS, DH))
    qkv = N('Transpose', qkv, perm=[2, 0, 3, 1, 4])
    q, k, v = [N('Squeeze', t, I(0)) for t in N('Split', qkv, I(1, 1, 1), n=3, axis=0)]
    fr = sd[p + '.rotary_embed.freqs'].numpy()
    q, k = rope(q, L, B, fr), rope(k, L, B, fr)
    q = N('Mul', q, C(DH ** -.5))
    a = N('Softmax', N('MatMul', q, N('Transpose', k, perm=[0, 1, 3, 2])), axis=-1)
    o = N('MatMul', a, v)
    g = N('Sigmoid', lin(x, p + '.to_gates'))
    g = N('Unsqueeze', N('Transpose', N('Reshape', g, I(B, L, HEADS)), perm=[0, 2, 1]), I(-1))
    o = N('Transpose', N('Mul', o, g), perm=[0, 2, 1, 3])
    return N('Reshape', lin(N('Reshape', o, I(B * L, HEADS * DH)), p + '.to_out.0', bias=False), I(B, L, DIM))
def ff(x, p, B, L):
    # Gelu именно com.microsoft: обычный (opset 20) DirectML отдаёт процессору, и данные ездят туда-сюда.
    x = norm(x, p + '.net.0', DIM)
    x = N('Reshape', x, I(B * L, DIM))
    return N('Reshape', lin(N('Gelu', lin(x, p + '.net.1'), domain='com.microsoft'), p + '.net.4'), I(B, L, DIM))
def tr(x, p, B, L):
    x = N('Add', attn(x, p + '.layers.0.0', B, L), x)
    x = N('Add', ff(x, p + '.layers.0.1', B, L), x)
    return norm(x, p + '.norm', DIM) if p + '.norm.gamma' in sd else x
m = torch.from_numpy(librosa.filters.mel(sr=44100, n_fft=2048, n_mels=NB)); m[0][0] = 1.; m[-1, -1] = 1.
fb = (m > 0).numpy(); bands = []
for b in fb:
    i = np.flatnonzero(b); assert (np.diff(i) == 1).all(); bands.append((int(i[0]), len(i)))
# вход: [T, 1025, 2 канала, 2 (re, im)]
cols = [N('Reshape', N('Slice', 'spec', I(s), I(s + n), I(1)), I(T, n * 4)) for s, n in bands]
emb = [N('Unsqueeze', lin(norm(x, f'band_split.to_features.{i}.0', bands[i][1] * 4), f'band_split.to_features.{i}.1'), I(0)) for i, x in enumerate(cols)]
x = N('Concat', *emb, axis=0)  # [60, T, D]
depth = 1 + max(int(k.split('.')[1]) for k in sd if k.startswith('layers.'))
for l in range(depth):
    gs = N('Split', x, I(*[GROUP] * (NB // GROUP)), n=NB // GROUP, axis=0)
    x = N('Concat', *[tr(g, f'layers.{l}.0', GROUP, T) for g in gs], axis=0)
    x = N('Transpose', x, perm=[1, 0, 2])
    fs = N('Split', x, I(*[FG] * (T // FG)), n=T // FG, axis=0)
    x = N('Concat', *[tr(g, f'layers.{l}.1', FG, NB) for g in fs], axis=0)
    if l < depth - 1: x = N('Transpose', x, perm=[1, 0, 2])
outs = []
for i, bx in enumerate(N('Split', x, I(*[1] * NB), n=NB, axis=1)):
    p = f'mask_estimators.0.to_freqs.{i}.0'
    y = N('Reshape', bx, I(T, DIM)); ks = sorted({int(k.split('.')[-2]) for k in sd if k.startswith(p + '.')})
    for j, q in enumerate(ks):
        y = lin(y, f'{p}.{q}')
        if j < len(ks) - 1: y = N('Tanh', y)
    a, b = N('Split', y, I(bands[i][1] * 4, bands[i][1] * 4), n=2, axis=-1)
    outs.append(N('Mul', a, N('Sigmoid', b)))
nodes.append(H.make_node('Concat', outs, ['mask'], axis=-1))
tot = sum(n for _, n in bands) * 4
g = H.make_graph(nodes, 'kim-melband-roformer', [H.make_tensor_value_info('spec', TP.FLOAT, [T, 1025, 2, 2])], [H.make_tensor_value_info('mask', TP.FLOAT, [T, tot])], inits)
mdl = H.make_model(g, opset_imports=[H.make_opsetid('', 20), H.make_opsetid('com.microsoft', 1)], producer_name='glow'); mdl.ir_version = 9
open(OUT, 'wb').write(mdl.SerializeToString())
un = [k for k in sd if k not in used]; print('nodes', len(nodes), 'depth', depth, 'tot', tot, 'unused', un[:6], len(un))
print('bands', bands)
import os; print(os.path.getsize(OUT))
