#include "dsp.hpp"

#include <cmath>

namespace signal_study {
namespace {
constexpr double pi = 3.141592653589793238462643383279502884;

bool between(double value, double low, double high) noexcept {
  return std::isfinite(value) && value >= low && value <= high;
}

void fields(const Config &config, double *values) noexcept {
  values[0] = config.rate;
  values[1] = config.highpass;
  values[2] = config.notch;
  values[3] = config.threshold_db;
  values[4] = config.ratio;
  values[5] = config.attack_ms;
  values[6] = config.release_ms;
  values[7] = config.makeup_db;
  values[8] = config.ceiling;
}

Biquad coefficients(double rate, double frequency, bool is_notch) noexcept {
  if (frequency == 0)
    return {};
  const double omega = 2 * pi * frequency / rate;
  const double c = std::cos(omega);
  const double q = is_notch ? 20 : std::sqrt(0.5);
  const double alpha = std::sin(omega) / (2 * q);
  const double a0 = 1 + alpha;
  Biquad filter;
  filter.b0 = (is_notch ? 1 : (1 + c) / 2) / a0;
  filter.b1 = (is_notch ? -2 * c : -(1 + c)) / a0;
  filter.b2 = filter.b0;
  filter.a1 = -2 * c / a0;
  filter.a2 = (1 - alpha) / a0;
  return filter;
}
} // namespace

double Biquad::tick(double input) noexcept {
  // Transposed direct form II, double state and arithmetic.
  const double output = b0 * input + z1;
  z1 = b1 * input - a1 * output + z2;
  z2 = b2 * input - a2 * output;
  return output;
}

bool Processor::configure(const Config &value) noexcept {
  if (!between(value.rate, 8000, 96000) ||
      std::floor(value.rate) != value.rate ||
      !(value.highpass == 0 || between(value.highpass, 20, 2000)) ||
      !(value.notch == 0 || between(value.notch, 20, 2000)) ||
      value.highpass >= value.rate * 0.45 || value.notch >= value.rate * 0.45 ||
      !between(value.threshold_db, -48, 0) || !between(value.ratio, 1, 12) ||
      !between(value.attack_ms, 1, 100) ||
      !between(value.release_ms, 5, 1000) || !between(value.makeup_db, 0, 18) ||
      !between(value.ceiling, 0.25, 1)) {
    return false;
  }
  config_ = value;
  hp_ = coefficients(value.rate, value.highpass, false);
  notch_ = coefficients(value.rate, value.notch, true);
  attack_ = std::exp(-1 / (value.rate * value.attack_ms * 0.001));
  release_ = std::exp(-1 / (value.rate * value.release_ms * 0.001));
  threshold_ = std::pow(10.0, value.threshold_db / 20);
  makeup_ = std::pow(10.0, value.makeup_db / 20);
  float limit = static_cast<float>(value.ceiling);
  if (limit > value.ceiling)
    limit = std::nextafter(limit, 0.0f);
  ceiling_ = limit;
  configured_ = true;
  reset();
  return true;
}

void Processor::reset() noexcept {
  hp_.z1 = hp_.z2 = notch_.z1 = notch_.z2 = envelope_ = 0;
  metrics_ = {};
}

bool Processor::process(const float *input, float *output, float *gains,
                        unsigned count) noexcept {
  if (!configured_ || !input || !output || count == 0 || count > max_block ||
      metrics_.frames + count > max_frames)
    return false;
  for (unsigned index = 0; index < count; ++index) {
    if (!between(input[index], -1, 1))
      return false;
  }
  for (unsigned index = 0; index < count; ++index) {
    const double sample = input[index];
    const double filtered = notch_.tick(hp_.tick(sample));
    const double magnitude = std::abs(filtered);
    const double coefficient = magnitude > envelope_ ? attack_ : release_;
    envelope_ = magnitude + coefficient * (envelope_ - magnitude);
    const double gain =
        envelope_ > threshold_
            ? std::pow(envelope_ / threshold_, 1 / config_.ratio - 1)
            : 1;
    double value = filtered * gain * makeup_;
    if (std::abs(value) > ceiling_) {
      value = value > 0 ? ceiling_ : -ceiling_;
      ++metrics_.clamped;
    }
    output[index] = static_cast<float>(value);
    if (gains)
      gains[index] = static_cast<float>(gain);
    ++metrics_.frames;
    metrics_.input_energy += sample * sample;
    metrics_.output_energy +=
        static_cast<double>(output[index]) * output[index];
    if (std::abs(sample) > metrics_.input_peak)
      metrics_.input_peak = std::abs(sample);
    if (std::abs(output[index]) > metrics_.output_peak)
      metrics_.output_peak = std::abs(output[index]);
    if (gain < metrics_.minimum_gain)
      metrics_.minimum_gain = gain;
  }
  return true;
}

Snapshot Processor::snapshot() const noexcept {
  Snapshot result;
  result.values[0] = configured_ ? 1 : 0;
  fields(config_, result.values + 1);
  const double state[] = {
      hp_.z1,
      hp_.z2,
      notch_.z1,
      notch_.z2,
      envelope_,
      static_cast<double>(metrics_.frames),
      static_cast<double>(metrics_.clamped),
      metrics_.input_energy,
      metrics_.output_energy,
      metrics_.input_peak,
      metrics_.output_peak,
      metrics_.minimum_gain,
  };
  for (unsigned i = 0; i < 12; ++i)
    result.values[10 + i] = state[i];
  return result;
}

bool Processor::restore(const Snapshot &snapshot) noexcept {
  const double *values = snapshot.values;
  if (!configured_ || values[0] != 1)
    return false;
  double current[9];
  fields(config_, current);
  for (unsigned i = 0; i < 9; ++i)
    if (values[i + 1] != current[i])
      return false;
  for (unsigned i = 10; i < 22; ++i)
    if (!between(values[i], -1e8, 1e8))
      return false;
  if (!between(values[14], 0, 1e4) || !between(values[15], 0, max_frames) ||
      std::floor(values[15]) != values[15] ||
      !between(values[16], 0, values[15]) ||
      std::floor(values[16]) != values[16] ||
      !between(values[17], 0, values[15]) ||
      !between(values[18], 0, values[15]) || !between(values[19], 0, 1) ||
      !between(values[20], 0, 1) || !between(values[21], 0, 1))
    return false;
  hp_.z1 = values[10];
  hp_.z2 = values[11];
  notch_.z1 = values[12];
  notch_.z2 = values[13];
  envelope_ = values[14];
  metrics_.frames = static_cast<std::uint64_t>(values[15]);
  metrics_.clamped = static_cast<std::uint64_t>(values[16]);
  metrics_.input_energy = values[17];
  metrics_.output_energy = values[18];
  metrics_.input_peak = values[19];
  metrics_.output_peak = values[20];
  metrics_.minimum_gain = values[21];
  return true;
}
} // namespace signal_study
