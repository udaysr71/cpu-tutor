---
id: beyond
title: Beyond the course
levels: [L22]
sources:
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Chapter 4, "Hardware Description Languages".'
  - 'IEEE Std 1800-2017, IEEE Standard for SystemVerilog: Unified Hardware Design, Specification, and Verification Language. IEEE, 2018.'
  - 'IEEE Std 754-2019, IEEE Standard for Floating-Point Arithmetic. IEEE, 2019.'
  - 'P. Kocher et al., "Spectre Attacks: Exploiting Speculative Execution", IEEE Symposium on Security and Privacy, 2019.'
  - 'M. Lipp et al., "Meltdown: Reading Kernel Memory from User Space", 27th USENIX Security Symposium, 2018.'
  - 'R. E. Bryant and D. R. O''Hallaron, Computer Systems: A Programmer''s Perspective, 3rd edition. Pearson, 2016. Section 8.2, "Processes" (system calls and user and kernel mode).'
---

## Hardware as text

Real chips are not drawn gate by gate. Engineers write them in a
[[hardware description language]] such as [[Verilog]], test them with a [[testbench]], and let
[[synthesis]] tools turn the text into gates ({{L22-verilog}}). One line such as
`assign y = op ? a + b : a & b;` is an adder, an AND and a MUX: the same parts you built by hand.

## Floating point by hand

Adding two floats is like adding numbers in scientific notation: shift the smaller one until the
exponents match, add the mantissas, then [[normalize]] the result. The stored exponent includes an
[[exponent bias]], so it can be negative ({{L22-float}}). IEEE 754 adds exact rules for rounding,
infinity and "not a number".

## Leaks through time

Caches and speculation make CPUs fast, and both leave traces. A [[side channel]] learns a secret
from such a trace, for example from how long a read takes: a [[cache timing attack]]
({{L22-sidechannel}}). [[Spectre]] and [[Meltdown]] (2018) made the CPU touch secret-dependent
cache lines during speculative execution; the work was thrown away, but the cache still showed it.

## The operating system

Programs run in user mode and ask the kernel for help with a [[system call]]: one special
instruction that switches to kernel mode at a fixed entry address ({{L22-syscall}}). An
[[exception]] comes from the running instruction itself (a divide by zero); an interrupt comes from
a device. The [[scheduler]] picks which thread runs on which core, and on which hardware thread.

## Reviewing what an AI wrote

When an AI tool writes Verilog, review it the way you test your own: compare it with the spec,
predict its outputs, and run a testbench. That is a [[code review]] ({{L22-review}}).
