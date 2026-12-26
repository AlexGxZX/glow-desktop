// Мост между Glow и Signalsmith Stretch (MIT): звук идёт вперемежку по каналам, как в ядре.
#include "signalsmith-stretch.h"

namespace {
struct Channel {
    float *data;
    int step;
    float &operator[](int i) const { return data[i * step]; }
};
struct Woven {
    float *data;
    int channels;
    Channel operator[](int c) const { return {data + c, channels}; }
};
struct Box {
    // Зерно постоянное: один и тот же трек звучит одинаково.
    signalsmith::stretch::SignalsmithStretch<float> s{1};
    int channels = 0;
};
}  // namespace

extern "C" {
void *glow_stretch_new(int channels, int block, int interval, float pitch, float tonality, float voice_base) {
    Box *b = new Box;
    b->channels = channels;
    b->s.configure(channels, block, interval);
    b->s.setTransposeFactor(pitch, tonality);
    if (pitch != 1.0f) {
        b->s.setFormantFactor(1.0f, true);
        b->s.setFormantBase(voice_base);
    }
    return b;
}
void glow_stretch_free(void *p) { delete static_cast<Box *>(p); }
int glow_stretch_lag_in(void *p) { return static_cast<Box *>(p)->s.inputLatency(); }
int glow_stretch_lag_out(void *p) { return static_cast<Box *>(p)->s.outputLatency(); }
void glow_stretch_run(void *p, float *in, int n, float *out, int m) {
    Box *b = static_cast<Box *>(p);
    b->s.process(Woven{in, b->channels}, n, Woven{out, b->channels}, m);
}
}
