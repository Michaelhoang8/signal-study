#include "dsp.hpp"

#include <array>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <new>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
bool forbid_new = false;
unsigned assertions = 0;
void expect(bool condition, const char *message) {
  ++assertions;
  if (!condition)
    throw std::runtime_error(message);
}
bool equal(const signal_study::Snapshot &a, const signal_study::Snapshot &b) {
  for (unsigned i = 0; i < 22; ++i)
    if (a.values[i] != b.values[i])
      return false;
  return true;
}
} // namespace

void *operator new(std::size_t size) {
  if (forbid_new)
    std::abort();
  if (void *result = std::malloc(size ? size : 1))
    return result;
  throw std::bad_alloc();
}
void *operator new[](std::size_t size) { return ::operator new(size); }
void operator delete(void *pointer) noexcept { std::free(pointer); }
void operator delete[](void *pointer) noexcept { std::free(pointer); }
void operator delete(void *pointer, std::size_t) noexcept {
  std::free(pointer);
}
void operator delete[](void *pointer, std::size_t) noexcept {
  std::free(pointer);
}

int main() {
  using namespace signal_study;
  try {
    Config config;
    Processor processor;
    std::array<float, 4096> input{}, output{}, gains{};
    expect(!processor.process(input.data(), output.data(), gains.data(), 1),
           "Unconfigured process accepted.");
    expect(processor.configure(config), "Default configuration rejected.");
    for (unsigned i = 0; i < input.size(); ++i)
      input[i] = static_cast<float>(0.6 * std::sin(i * 0.13) +
                                    0.35 * std::sin(i * 0.024));
    const auto before = processor.snapshot();
    Config invalid = config;
    invalid.highpass = std::numeric_limits<double>::quiet_NaN();
    expect(!processor.configure(invalid) && equal(before, processor.snapshot()),
           "Invalid config changed state.");
    invalid = config;
    invalid.rate = 16000.5;
    expect(!processor.configure(invalid), "Fractional sample rate accepted.");
    output.fill(0.123f);
    const float last = input.back();
    input.back() = std::numeric_limits<float>::infinity();
    expect(!processor.process(input.data(), output.data(), gains.data(),
                              input.size()),
           "Nonfinite sample accepted.");
    expect(equal(before, processor.snapshot()),
           "Rejected block changed state.");
    for (float value : output)
      expect(value == 0.123f, "Rejected block changed output.");
    input.back() = last;
    expect(!processor.process(input.data(), output.data(), nullptr, 0),
           "Empty block accepted.");
    expect(
        !processor.process(input.data(), output.data(), nullptr, max_block + 1),
        "Oversized block accepted.");
    expect(!processor.process(nullptr, output.data(), nullptr, 1),
           "Null input accepted.");
    forbid_new = true;
    const bool processed = processor.process(input.data(), output.data(),
                                             gains.data(), input.size());
    forbid_new = false;
    expect(processed, "Valid block rejected.");
    for (unsigned i = 0; i < output.size(); ++i) {
      expect(std::isfinite(output[i]) && std::abs(output[i]) <= config.ceiling,
             "Output exceeds requested ceiling.");
      expect(gains[i] >= 0 && gains[i] <= 1, "Gain is outside unit interval.");
    }
    const auto whole_state = processor.snapshot();
    std::array<float, 4096> partitioned{}, partitioned_gain{};
    processor.reset();
    unsigned position = 0;
    std::uint32_t random = 71;
    while (position < input.size()) {
      random = random * 1664525U + 1013904223U;
      const unsigned remaining = static_cast<unsigned>(input.size()) - position;
      const unsigned count = std::min(remaining, 1 + random % 197);
      expect(processor.process(input.data() + position,
                               partitioned.data() + position,
                               partitioned_gain.data() + position, count),
             "Partition rejected.");
      position += count;
    }
    expect(partitioned == output && partitioned_gain == gains,
           "Partition changes output/gain.");
    expect(equal(whole_state, processor.snapshot()),
           "Partition changes final state/statistics.");
    processor.reset();
    expect(processor.process(input.data(), partitioned.data(), nullptr, 173),
           "Prefix rejected.");
    auto saved = processor.snapshot();
    Processor restored;
    expect(restored.configure(config) && restored.restore(saved),
           "Valid snapshot rejected.");
    expect(restored.process(input.data() + 173, partitioned.data() + 173,
                            nullptr, 4096 - 173),
           "Restored tail rejected.");
    expect(partitioned == output && equal(whole_state, restored.snapshot()),
           "Snapshot resume differs.");
    const auto valid_saved = saved;
    for (unsigned field : {0U, 1U, 10U, 15U, 21U}) {
      saved = valid_saved;
      saved.values[field] = std::numeric_limits<double>::infinity();
      const auto unchanged = restored.snapshot();
      expect(!restored.restore(saved) && equal(unchanged, restored.snapshot()),
             "Malformed snapshot mutated state.");
    }
    saved = valid_saved;
    saved.values[15] = max_frames;
    saved.values[16] = 0;
    expect(restored.restore(saved), "Bounded terminal snapshot rejected.");
    expect(!restored.process(input.data(), output.data(), nullptr, 1),
           "Frame budget exceeded.");
    Config bypass{16000, 0, 0, 0, 1, 8, 180, 0, 1};
    expect(restored.configure(bypass), "Bypass config rejected.");
    auto in_place = input;
    expect(restored.process(in_place.data(), in_place.data(), nullptr,
                            in_place.size()),
           "In-place processing rejected.");
    expect(in_place == input, "Bypass changes PCM samples.");
    restored.reset();
    input.fill(0);
    expect(restored.process(input.data(), output.data(), nullptr, input.size()),
           "Silence rejected.");
    for (float value : output)
      expect(value == 0, "Reset introduces output from prior stream.");
    std::cout << "{\"passed\":true,\"assertions\":" << assertions
              << ",\"checks\":[\"configuration_atomicity\",\"block_atomicity\","
                 "\"bounded_buffers_and_frames\","
              << "\"random_partition_invariance\",\"state_snapshot_resume\","
                 "\"malformed_snapshot_atomicity\","
              << "\"float_output_ceiling\",\"no_cpp_new_in_process\",\"in_"
                 "place_bypass\",\"reset_silence\"]}\n";
    return 0;
  } catch (const std::exception &error) {
    forbid_new = false;
    std::cerr << error.what() << '\n';
    return 1;
  }
}
