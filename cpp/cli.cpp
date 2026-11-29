#include "dsp.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
unsigned u16(const unsigned char *bytes) {
  return bytes[0] | (unsigned(bytes[1]) << 8);
}
std::uint32_t u32(const unsigned char *bytes) {
  return u16(bytes) | (std::uint32_t(u16(bytes + 2)) << 16);
}

struct Audio {
  unsigned rate;
  std::vector<float> samples;
};

Audio read_wav(const std::string &path) {
  std::ifstream stream(path, std::ios::binary | std::ios::ate);
  if (!stream)
    throw std::runtime_error("Cannot open input WAV.");
  const auto length = stream.tellg();
  if (length < 44 || length > 8 * 1024 * 1024)
    throw std::runtime_error("WAV size outside bounds.");
  std::vector<unsigned char> bytes(static_cast<std::size_t>(length));
  stream.seekg(0);
  stream.read(reinterpret_cast<char *>(bytes.data()), length);
  if (!stream || std::memcmp(bytes.data(), "RIFF", 4) ||
      std::memcmp(bytes.data() + 8, "WAVE", 4) ||
      u32(bytes.data() + 4) != bytes.size() - 8)
    throw std::runtime_error("Invalid RIFF envelope.");
  bool have_format = false, have_data = false;
  unsigned rate = 0;
  std::size_t data_start = 0, data_size = 0;
  for (std::size_t offset = 12; offset < bytes.size();) {
    if (bytes.size() - offset < 8)
      throw std::runtime_error("Truncated chunk header.");
    const auto size = std::size_t(u32(bytes.data() + offset + 4));
    const auto start = offset + 8;
    if (size > bytes.size() - start || (size & 1) > bytes.size() - start - size)
      throw std::runtime_error("Truncated chunk body/padding.");
    if (std::memcmp(bytes.data() + offset, "fmt ", 4) == 0) {
      if (have_format || size != 16 || u16(bytes.data() + start) != 1 ||
          u16(bytes.data() + start + 2) != 1 ||
          u16(bytes.data() + start + 14) != 16 ||
          u16(bytes.data() + start + 12) != 2)
        throw std::runtime_error("Require one mono PCM16 format chunk.");
      rate = u32(bytes.data() + start + 4);
      if (rate < 8000 || rate > 96000 ||
          u32(bytes.data() + start + 8) != rate * 2)
        throw std::runtime_error("Invalid PCM sample rate/byte rate.");
      have_format = true;
    } else if (std::memcmp(bytes.data() + offset, "data", 4) == 0) {
      if (have_data || size == 0 || size % 2 ||
          size / 2 > signal_study::max_frames)
        throw std::runtime_error(
            "Require one bounded nonempty PCM data chunk.");
      have_data = true;
      data_start = start;
      data_size = size;
    }
    offset = start + size + (size & 1);
  }
  if (!have_format || !have_data)
    throw std::runtime_error("Missing PCM format/data.");
  Audio audio{rate, std::vector<float>(data_size / 2)};
  for (std::size_t index = 0; index < audio.samples.size(); ++index) {
    const unsigned encoded = u16(bytes.data() + data_start + 2 * index);
    const int sample = encoded < 32768 ? int(encoded) : int(encoded) - 65536;
    audio.samples[index] = static_cast<float>(sample / 32768.0);
  }
  return audio;
}

double argument(const char *text) {
  std::size_t used = 0;
  const std::string value(text);
  const double result = std::stod(value, &used);
  if (used != value.size() || !std::isfinite(result))
    throw std::runtime_error("Invalid numeric argument.");
  return result;
}

void save(const std::string &path, const std::vector<float> &data) {
  // These reference artifacts are explicitly IEEE754 little-endian float32.
  const unsigned marker = 1;
  if (*reinterpret_cast<const unsigned char *>(&marker) != 1 ||
      sizeof(float) != 4)
    throw std::runtime_error(
        "Float artifact encoding requires a little-endian IEEE754 host.");
  std::ofstream stream(path, std::ios::binary);
  stream.write(reinterpret_cast<const char *>(data.data()),
               data.size() * sizeof(float));
  if (!stream)
    throw std::runtime_error("Cannot write output artifact.");
}

void coefficients(std::ostream &out, const signal_study::Biquad &filter) {
  out << '[' << filter.b0 << ',' << filter.b1 << ',' << filter.b2 << ",1,"
      << filter.a1 << ',' << filter.a2 << ']';
}
} // namespace

int main(int argc, char **argv) {
  try {
    if (argc != 14) {
      std::cerr << "usage: signal-cli input.wav output.f32 gains.f32 "
                   "report.json block hp notch threshold_db ratio attack_ms "
                   "release_ms makeup_db ceiling\n";
      return 2;
    }
    const double block_value = argument(argv[5]);
    if (block_value < 1 || block_value > signal_study::max_block ||
        std::floor(block_value) != block_value)
      throw std::runtime_error("Invalid block length.");
    const unsigned block = static_cast<unsigned>(block_value);
    Audio audio = read_wav(argv[1]);
    signal_study::Config config{
        double(audio.rate), argument(argv[6]),  argument(argv[7]),
        argument(argv[8]),  argument(argv[9]),  argument(argv[10]),
        argument(argv[11]), argument(argv[12]), argument(argv[13])};
    signal_study::Processor processor;
    if (!processor.configure(config))
      throw std::runtime_error("Configuration outside DSP bounds.");
    std::vector<float> output(audio.samples.size()),
        gains(audio.samples.size());
    std::vector<double> elapsed;
    elapsed.reserve((audio.samples.size() + block - 1) / block);
    for (std::size_t offset = 0; offset < audio.samples.size();
         offset += block) {
      const unsigned count = static_cast<unsigned>(
          std::min<std::size_t>(block, audio.samples.size() - offset));
      const auto before = std::chrono::steady_clock::now();
      if (!processor.process(audio.samples.data() + offset,
                             output.data() + offset, gains.data() + offset,
                             count))
        throw std::runtime_error("DSP block rejected.");
      elapsed.push_back(std::chrono::duration<double, std::micro>(
                            std::chrono::steady_clock::now() - before)
                            .count());
    }
    save(argv[2], output);
    save(argv[3], gains);
    const auto &metrics = processor.metrics();
    std::ofstream report(argv[4]);
    report << std::setprecision(17) << "{\n  \"frames\":" << metrics.frames
           << ",\n  \"rate\":" << audio.rate
           << ",\n  \"clamped\":" << metrics.clamped
           << ",\n  \"input_peak\":" << metrics.input_peak
           << ",\n  \"output_peak\":" << metrics.output_peak
           << ",\n  \"input_rms\":"
           << std::sqrt(metrics.input_energy / metrics.frames)
           << ",\n  \"output_rms\":"
           << std::sqrt(metrics.output_energy / metrics.frames)
           << ",\n  \"minimum_gain\":" << metrics.minimum_gain
           << ",\n  \"highpass_sos\":";
    coefficients(report, processor.highpass());
    report << ",\n  \"notch_sos\":";
    coefficients(report, processor.notch());
    report << ",\n  \"block_microseconds\":[";
    for (std::size_t i = 0; i < elapsed.size(); ++i)
      report << (i ? "," : "") << elapsed[i];
    report << "]\n}\n";
    if (!report)
      throw std::runtime_error("Cannot write report.");
    return 0;
  } catch (const std::exception &error) {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
