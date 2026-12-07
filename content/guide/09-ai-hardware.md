---
id: ai-hardware
title: Hardware for AI
levels: [L21]
sources:
  - 'N. P. Jouppi et al., "In-Datacenter Performance Analysis of a Tensor Processing Unit", Proceedings of the 44th International Symposium on Computer Architecture (ISCA), 2017.'
  - 'H. T. Kung, "Why Systolic Architectures?", IEEE Computer, vol. 15, no. 1, 1982.'
  - 'IEEE Std 754-2019, IEEE Standard for Floating-Point Arithmetic. IEEE, 2019.'
  - 'G. M. Amdahl, "Validity of the Single Processor Approach to Achieving Large Scale Computing Capabilities", AFIPS Spring Joint Computer Conference, 1967.'
  - 'R. H. Dennard et al., "Design of Ion-Implanted MOSFET''s with Very Small Physical Dimensions", IEEE Journal of Solid-State Circuits, vol. 9, no. 5, 1974.'
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Chapter 4, "Data-Level Parallelism in Vector, SIMD, and GPU Architectures", and Chapter 7, "Domain-Specific Architectures".'
---

## A neural network is mostly multiplying

A [[shift-and-add multiplier]] adds one shifted copy of A for each 1 bit of B ({{L21-mul4}}). An
[[array multiplier]] computes all the rows at once in a grid of adders. Add an adder and an
accumulator register and you have a [[multiply-accumulate (MAC)]] unit: ACC = ACC + A × B
({{L21-mac}}).

A [[neuron]] computes a [[dot product]] of its inputs and its [[weight]]s, then an
[[activation function]] such as [[ReLU]] ({{L21-neuron}}). A layer of neurons is a
[[matrix multiplication]], and a large model is billions of them, so the MAC is the core step.

## Numbers for AI

[[Floating point]] ([[IEEE 754]]) stores a [[sign]], an [[exponent]] and a [[mantissa]]. [[FP32]]
uses 4 bytes; [[FP16]] and [[BF16]] use 2 (BF16 keeps the range of FP32 with less precision).
Neural networks tolerate small errors, so they often run in [[INT8]] or even 4 bits.
[[Quantization]] stores each weight as a small integer and a shared scale ({{L21-quant}}).

## Memory is the limit

[[Model size]] = [[parameter]]s × bytes per parameter: 7 billion parameters in FP16 is 14 GB. To
write one token, a language model reads all its weights once, so [[memory bandwidth]] limits the
[[tokens per second]] ({{L21-memory}}). That is why AI chips use [[HBM]], memory stacked next to the
chip with a very wide bus, and why quantization makes a model both smaller and faster.

## Chips built for the task

A GPU has thousands of simple cores and wins at matrix math. An [[AI accelerator]] goes further:
an [[ASIC]] built for one job. Google's [[TPU]] is built around a [[systolic array]], a grid of MAC
units that pass values to their neighbours every cycle, so each value is read from memory once.
H. T. Kung made the case for systolic arrays in 1982; the first TPU, described in 2017, has a 256 × 256 array of 8-bit MAC units. Phones
and laptops have an [[NPU]] for the same reason; an [[FPGA]] is a chip whose logic you can set
after it is made.

## Why chips changed

[[Moore's law]] (the observation that transistor counts doubled about every two years) went on for
decades. [[Dennard scaling]] (smaller transistors use less power each) ended in the mid-2000s: faster
clocks began to cost too much power. [[Dynamic power]] grows with C × V² × f, so the industry
turned to more cores, then to special units: [[heterogeneous computing]] on an [[SoC]], judged by
[[performance per watt]]. [[Amdahl's law]] sets the limit on all of it: the serial part of a
program caps its speedup, however many cores there are ({{L21-boss}}).

## Where the watts go

Dynamic power is α × C × V² × f, where α is the [[activity factor]]. [[Leakage power]] flows even
when nothing switches. [[Clock gating]] stops the clock of an idle unit and removes its dynamic
power; only turning off its supply stops leakage. [[DVFS]] lowers the voltage and the frequency
together when there is less work: half of each gives an eighth of the dynamic power
({{L21-power}}).
