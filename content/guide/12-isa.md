---
id: isa
title: Instruction sets in the real world
levels: [L12, L15]
sources:
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 2, "Instructions: Language of the Computer".'
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Appendix A, "Instruction Set Principles".'
  - 'D. A. Patterson and D. R. Ditzel, "The Case for the Reduced Instruction Set Computer", ACM SIGARCH Computer Architecture News, vol. 8, no. 6, 1980.'
  - 'A. Waterman and K. Asanović (editors), The RISC-V Instruction Set Manual, Volume I: Unprivileged ISA, document version 20191213. RISC-V Foundation, 2019.'
  - 'Intel 64 and IA-32 Architectures Software Developer''s Manual, Volume 2: Instruction Set Reference, Chapter 2, "Instruction Format". Intel Corporation.'
---

## Your ISA

Your CPU has 16 instructions of 1 or 2 bytes: the [[opcode]] in the top bits, then register fields
and sometimes an immediate byte ({{L12-decode}}). Apart from the stack instructions, only LD and ST
touch memory, so it is a [[load-store architecture]]. That is a small [[RISC]] design, and the same choices show up in every
real ISA.

## RISC and CISC

In the 1970s, many instructions could read memory, compute and write back in one step, and each
was run by [[microcode]]. That is [[CISC]]. Patterson and Ditzel (1980) argued for few, simple
instructions that a pipeline can run one per cycle: RISC. ARM, MIPS and RISC-V are RISC designs.

x86 is CISC: an instruction is 1 to 15 bytes long ([[variable length]]). A modern x86 core decodes
each instruction into simple micro-operations and runs those on a RISC-like core inside. ARM's
64-bit ISA uses 4-byte instructions ([[fixed length]]), so the decoder can find many instructions in
one cycle.

## RISC-V

RISC-V is an open ISA from the University of California, Berkeley (2010). Anyone may build it
without a licence. The base integer set has about 40 instructions; extensions add multiply (M),
floating point (F and D), compressed 2-byte instructions (C) and vectors (V). It is a good next
step after this course: read the manual and compare it with your own ISA.

## Reading machine code

An [[assembler]] turns text into bytes; a [[disassembler]] turns bytes back into text
({{L15-disasm}}). With a fixed-length ISA, a disassembler can start at any instruction. With a
variable-length ISA it must know where an instruction starts, or it reads the wrong bytes.
