---
id: memory
title: Circuits that remember
levels: [L07, L08, L09, L10]
sources:
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Chapter 3, "Sequential Logic Design", and Section 5.5, "Memory Arrays".'
  - 'N. Nisan and S. Schocken, The Elements of Computing Systems, 2nd edition. MIT Press, 2021. Chapter 3, "Memory".'
  - 'E. F. Moore, "Gedanken-Experiments on Sequential Machines", in Automata Studies, Princeton University Press, 1956; G. H. Mealy, "A Method for Synthesizing Sequential Circuits", Bell System Technical Journal, vol. 34, 1955.'
---

## Feedback makes memory

So far each output depended only on the inputs of now. Connect an output back to an input, and
the circuit can keep a [[state]]: that is [[sequential logic]]. Two cross-coupled NAND gates make
an [[SR latch]] ({{L07-sr}}): S sets it to 1, R resets it to 0, and with both inputs idle it holds
its bit. With S and R both active it enters the [[forbidden state]], and when both are released at
once, it can oscillate.

A [[D latch]] adds a gate: while the enable is 1 the latch is [[transparent]] (Q follows D), and
when the enable goes to 0 it holds the last value ({{L07-dlatch}}).

## The clock

A latch that is transparent for a long time is hard to use: a value can run through several
latches in one go. So computers use a [[clock]] and [[flip-flop]]s. A flip-flop takes D only at
the [[rising edge]] of the clock ({{L07-dff}}). Two latches in a row, one open while the clock is
0 and one while it is 1, make an [[edge-triggered]] [[master-slave]] flip-flop.

Every flip-flop has timing rules: D must be stable for the [[setup time]] before the edge and the
[[hold time]] after it. If not, the flip-flop can stay between 0 and 1 for a while:
[[metastability]]. The [[clock period]] must be long enough for the slowest path between two
flip-flops. That path sets the highest clock [[frequency]] of a chip.

## Registers, counters and buses

Eight flip-flops with a shared clock and a load signal make an 8-bit [[register]]
({{L08-reg8}}).

Many parts share one set of wires, a bus. Real chips often use a [[tri-state buffer]] for each
driver, so only one drives the bus at a time; two drivers at once is [[bus contention]]. This game
uses a MUX bus, which cannot have contention ({{L08-bus4}}).

Feed a register its own value plus 1 and it is a [[counter]] ({{L08-count4}}). The
[[program counter (PC)]] of a CPU is such a counter, with a way to load a new value for jumps
({{L08-boss}}).

## State machines

A [[finite state machine (FSM)]] is a register for the state, [[next-state logic]] that computes
the next state, and [[output logic]]. In a [[Moore machine]] the outputs depend only on the
state; in a [[Mealy machine]] they also depend on the inputs. A [[state diagram]] or a
[[state table]] describes it. [[One-hot encoding]] uses one flip-flop per state: more flip-flops,
simpler logic ({{L09-ring}}). The traffic light in {{L09-boss}} is a Moore machine.

## Memory arrays

A RAM is a row of registers with a decoder for writes and a MUX for reads; an [[address]] picks
one register ({{L10-ram4}}). A [[register file]] is the same idea at a small size, with more ports
({{L10-regfile}}). Each [[read port]] and [[write port]] has its own address.

Real chips build memory from smaller cells than flip-flops: [[SRAM]] stores a bit in six
transistors and is fast (caches use it); [[DRAM]] stores a bit as a charge in one capacitor and is
dense but must be refreshed (main memory uses it). A [[ROM]] holds fixed data. A [[memory map]]
says which addresses go to which device ({{L10-boss}}).

## What this game makes simpler

- Every NAND here has the same delay of one step. Real gates have delays that depend on their
  load and their wires, so timing tools compute every path.
- The clock reaches every flip-flop at the same moment here. On a chip it does not (clock skew),
  and designers leave a margin for it.
- The RAM of your CPU answers in the same cycle as the address (an asynchronous read). Real SRAM
  and DRAM blocks are clocked: the data comes one or more cycles later, and the pipeline must wait
  for it or hide the wait. You build such a clocked RAM in {{L19-clocked}}.
