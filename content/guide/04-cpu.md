---
id: cpu
title: The datapath and the control unit
levels: [L11, L12]
sources:
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 2, "Instructions: Language of the Computer", and Chapter 4, "The Processor" (the first sections: a simple datapath and its control).'
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Chapter 6, "Architecture", and Chapter 7, "Microarchitecture".'
  - 'N. Nisan and S. Schocken, The Elements of Computing Systems, 2nd edition. MIT Press, 2021. Chapter 4, "Machine Language", and Chapter 5, "Computer Architecture".'
  - 'M. V. Wilkes, "The Best Way to Design an Automatic Calculating Machine", Manchester University Computer Inaugural Conference, 1951 (the origin of microprogramming).'
---

## Two halves of a CPU

A CPU has a [[datapath]] and a [[control path]]. The datapath holds and changes the data: the
register file, the ALU, and the MUXes and buses between them ({{L11-datapath}}). The control path
decides, in each [[clock cycle]], what the datapath does. It does this with [[control signal]]s:
which registers to read, which ALU operation, whether to write the result back.

All control signals for one cycle together form a [[control word]]. The word for R2 ← R0 + R1
reads R0 and R1, adds them and writes R2. That arrow notation is
[[register transfer notation (RTL)]].

## Fetch, decode, execute

A program is a list of instructions in memory. The CPU runs it in a loop:

- [[fetch]]: read the instruction at the PC into the [[instruction register (IR)]], and add 1
  to the PC ({{L11-fetch}});
- [[decode]]: turn the instruction's bits into control signals;
- [[execute]]: do the work in the datapath, and [[write-back]] the result.

In {{L11-boss}} you are the control unit: you set each control word by hand.

A [[single-cycle]] CPU does all of this in one long clock cycle. A [[multi-cycle]] CPU, like
yours, splits it into shorter steps, so a fast step does not wait for the slowest one.

## The instruction set

The [[ISA]] is the contract between software and hardware: the instructions, the registers and
how each instruction is encoded as bits. Your 8-bit ISA has an [[instruction format]] with an
[[opcode]] in the top bits and [[register field]]s below it ({{L12-decode}}). How a particular chip
builds an ISA is its [[microarchitecture]]. One ISA can have many microarchitectures: x86 has been
built by Intel and AMD in dozens of different ways.

ISAs differ in style. A [[RISC]] ISA has few, simple instructions of a [[fixed length]], and only
loads and stores touch memory (a [[load-store architecture]]). A [[CISC]] ISA has many
instructions of [[variable length]], and some do a lot of work at once. RISC-V and ARM are RISC;
x86 is CISC (though modern x86 chips translate their instructions into simpler internal ones).

## The control unit

The [[control unit]] turns the opcode and the current step into the control word. Your control
unit is [[hardwired control]]: gates compute every signal ({{L12-control}}). The other way is
[[microcode]]: a table in a [[control store]], one [[microinstruction]] (one control word) per
step. Maurice Wilkes invented it in 1951 to make control units regular and easy to change. Each
step of an instruction is a [[T-state]].

Real control units also handle the cases this course leaves out: an instruction that faults (a
bad address, a divide by zero) must stop cleanly, so that the operating system can see exactly
which instruction failed. Designers call this a precise exception, and it shapes the whole
pipeline of a modern core.

In {{L12-boss}} the pieces meet: the decoder, the control unit, the datapath, the PC and a ROM of
hand-encoded [[machine code]] run a program until [[HALT]].
