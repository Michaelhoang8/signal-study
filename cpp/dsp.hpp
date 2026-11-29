#pragma once

#include <cstdint>

namespace signal_study {

constexpr unsigned max_block = 4096;
constexpr std::uint64_t max_frames = 1920000;

struct Config {
  double rate = 16000;
  double highpass = 80;
  double notch = 60;
  double threshold_db = -24;
  double ratio = 4;
  double attack_ms = 8;
  double release_ms = 180;
  double makeup_db = 6;
  double ceiling = 0.98;
};

struct Biquad {
  double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  double z1 = 0, z2 = 0;
  double tick(double input) noexcept;
};

struct Metrics {
  std::uint64_t frames = 0, clamped = 0;
  double input_energy = 0, output_energy = 0;
  double input_peak = 0, output_peak = 0, minimum_gain = 1;
};

// Version + all nine configuration values + twelve state/statistic values.
struct Snapshot {
  double values[22] = {};
};

class Processor {
public:
  // Success resets all stream state. Invalid configuration leaves it untouched.
  bool configure(const Config &candidate) noexcept;
  void reset() noexcept;
  // All arguments and input samples are checked before any state/output
  // mutation. Buffers must hold count samples and may not partially overlap;
  // exact in-place input/output is supported. The optional gain buffer is
  // separate.
  bool process(const float *input, float *output, float *gains,
               unsigned count) noexcept;
  Snapshot snapshot() const noexcept;
  bool restore(const Snapshot &snapshot) noexcept;
  const Metrics &metrics() const noexcept { return metrics_; }
  const Config &config() const noexcept { return config_; }
  const Biquad &highpass() const noexcept { return hp_; }
  const Biquad &notch() const noexcept { return notch_; }

private:
  Config config_{};
  Biquad hp_{}, notch_{};
  Metrics metrics_{};
  double envelope_ = 0, attack_ = 0, release_ = 0, threshold_ = 1, makeup_ = 1;
  double ceiling_ = 1;
  bool configured_ = false;
};

} // namespace signal_study
