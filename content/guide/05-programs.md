---
id: programs
title: Programs on your CPU
levels: [L13, L14, L15, L16, L17]
sources:
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 2, "Instructions: Language of the Computer" (branches, procedures and the stack, addressing, translating and starting a program), and Section 1.6, "Performance".'
  - 'R. E. Bryant and D. R. O''Hallaron, Computer Systems: A Programmer''s Perspective, 3rd edition. Pearson, 2016. Chapter 3, "Machine-Level Representation of Programs", Chapter 7, "Linking", and Chapter 8, "Exceptional Control Flow".'
  - 'N. Nisan and S. Schocken, The Elements of Computing Systems, 2nd edition. MIT Press, 2021. Chapter 6, "Assembler".'
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Chapter 9, "Embedded I/O Systems" (memory-mapped I/O).'
---

## Jumps make loops

Without jumps, a CPU runs each instruction once, from top to bottom. A [[jump]] loads a new
address into the PC. A [[conditional branch]] jumps only when a flag says so: JZ jumps when the
zero flag is 1 ({{L13-branch}}). The flags link the ALU to the control unit.

[[CMP]] subtracts without keeping the result, only the flags. "CMP R1, R2 then JZ" is the
hardware form of "if R1 equals R2". A [[loop]] is a test and a jump back. Test the
[[loop counter]] at the top, so a count of 0 runs the loop 0 times ({{L13-sum}}). Write the steps
as [[pseudocode]] first; then translate them by [[hand assembly]]. A [[trace table]], one row per
step, is the best way to check a loop by hand.

The boss of L13 multiplies, divides and makes Fibonacci numbers with loops. Early CPUs such as the
6502 had no multiply instruction; programs did it exactly this way ({{L13-boss}}).

## Memory, the stack and subroutines

The [[stack]] is memory used last in, first out. The [[stack pointer (SP)]] holds the address of
the top; on your CPU it grows down from F0 ({{L14-sp}}).

A [[load]] reads a byte from memory into a register and a [[store]] writes one back. When a
register holds an address, it is a [[pointer]]: one instruction can then reach every element of an
[[array]] ({{L14-copy}}). The way an instruction finds its operand is its [[addressing mode]].

[[CALL]] pushes the [[return address]] and
jumps to a [[subroutine]]; [[RET]] pops it back into the PC. A [[calling convention]] says who
saves which register: [[caller-saved]] registers are the caller's job, [[callee-saved]] ones the
subroutine's ({{L14-boss}}). Because every call gets its own [[stack frame]], a function can even
call itself: [[recursion]].

## Assembly language

Writing hex is slow and easy to get wrong. [[Assembly language]] gives each instruction a
[[mnemonic]] and each address a [[label]]. An [[assembler]] turns it into bytes in two passes:
pass 1 builds the [[symbol table]] of label addresses, and pass 2 writes the bytes
({{L15-symtab}}). A [[directive]] such as .org talks to the assembler, not to the CPU.

For larger programs a [[compiler]] turns C into assembly, the assembler makes [[object code]], a
[[linker]] joins the pieces, and a [[loader]] puts the program in memory: the [[toolchain]]
({{L15-boss}}).

## Input and output

Your CPU reaches devices with [[memory-mapped I/O]]: the addresses F0 to F2 are not RAM but the
switches, the LEDs and the display ({{L16-echo}}). A program that reads a device again and again
until it changes is [[polling]] ({{L16-wait}}). An [[interrupt]] is the other way: the device
sends an [[IRQ]], and the CPU calls an [[ISR]] at the address in the [[interrupt vector]]. The ISR
must save every register it changes ([[context save]]), because it can run between any two
instructions ({{L16-boss}}). When the ISR is done, [[return from interrupt]] (RETI) pops the
return address and turns interrupts on again ({{L16-irq}}).

## How fast is it?

The time of a program is instructions × [[CPI]] × clock period: the
[[iron law of performance]] ({{L17-perf}}). Your CPU has a CPI of about 2: every instruction has a
fetch step and an execute step. Faster CPUs attack all three factors: better instructions, more
work per cycle (Chapter 6), and a faster clock. A [[benchmark]] is a fixed program that compares
them fairly.

## Does it work?

A test passes only if it could fail. Each test row checks only the paths that it uses, so a bug on
another path stays hidden. [[Test coverage]] measures how much of the behavior the tests check, and
a [[corner case]] such as 15 + 15 often finds what the easy rows miss ({{L17-tests}}).
