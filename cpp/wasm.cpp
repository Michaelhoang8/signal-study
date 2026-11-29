#include "dsp.hpp"

namespace {
signal_study::Processor processor;
float input[signal_study::max_block];
float output[signal_study::max_block];
float gain[signal_study::max_block];
signal_study::Snapshot saved;
} // namespace

extern "C" {
int ss_configure(double rate, double hp, double notch, double threshold,
                 double ratio, double attack, double release, double makeup,
                 double ceiling) {
  return processor.configure(
      {rate, hp, notch, threshold, ratio, attack, release, makeup, ceiling});
}
void ss_reset() { processor.reset(); }
float *ss_input() { return input; }
float *ss_output() { return output; }
float *ss_gain() { return gain; }
int ss_process(unsigned count) {
  return processor.process(input, output, gain, count);
}
double *ss_snapshot() {
  saved = processor.snapshot();
  return saved.values;
}
int ss_restore() { return processor.restore(saved); }
}
