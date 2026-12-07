---
id: pipeline
title: Pipelines
levels: [L18]
sources:
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 4, "The Processor" (the sections on pipelining, data hazards and forwarding, and control hazards).'
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Appendix C, "Pipelining: Basic and Intermediate Concepts", and Section 3.3 (branch prediction).'
  - 'J. E. Smith, "A Study of Branch Prediction Strategies", Proceedings of the 8th International Symposium on Computer Architecture (ISCA), 1981.'
---

## An assembly line

Your CPU finishes one instruction before it starts the next. A [[pipeline]] overlaps them, like an
assembly line. The classic pipeline has five [[pipeline stage]]s: [[IF]] (fetch), [[ID]] (decode
and read registers), [[EX]] (ALU), [[MEM]] (load or store) and [[WB]] (write-back). A
[[pipeline register]] between two stages holds the values of the instruction in it.

With no stalls, n instructions take n + 4 cycles in place of 5n ({{L18-stages}}). The pipeline
does not make one instruction faster; it finishes one instruction per cycle. It raises
[[throughput]], not latency.

## Hazards

Sometimes the next instruction cannot go on: a [[hazard]].

- A [[structural hazard]]: two stages need the same part in the same cycle, for example one memory
  for IF and MEM. Separate instruction and data memories remove it.
- A [[data hazard]]: an instruction needs a value that an earlier one has not written yet: a
  [[RAW dependency]] ({{L18-hazard}}). The pipeline can [[stall]], which inserts a [[bubble]].
- A [[control hazard]]: after a branch, the pipeline does not know which instruction comes next.

## Forwarding

Most data hazards need no stall. The result exists at the end of EX; only the register file gets
it late. [[Forwarding]] sends it straight back into EX of the next instruction ({{L18-forward}}).
A load is the exception: its data comes at the end of MEM, so the next instruction must still wait
one cycle.

## Branch prediction

Waiting for every branch to be decided costs cycles: the [[branch penalty]]. So the CPU guesses.
A [[branch predictor]] keeps a 2-bit saturating counter per branch: two wrong guesses in a row are
needed to change its mind, so a loop costs one [[misprediction]] at its end, not two
({{L18-predict}}). James Smith studied these counters in 1981; modern predictors combine thousands
of them with the history of recent branches and guess right far more than 90% of the time.

A direction guess is not enough: to fetch at once, the core must also know where a taken branch
goes. A [[branch target buffer]], a small cache of branch addresses and their targets, gives it in
the fetch stage, before the branch is even decoded.

In {{L18-boss}} you fill a pipeline diagram with a load-use stall, forwarding and a wrong guess.
Then trace the fetch unit with a BTB in {{L18-btb}}.
