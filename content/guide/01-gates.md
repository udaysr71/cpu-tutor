---
id: gates
title: From switches to gates
levels: [L00, L01, L02, L03]
sources:
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Chapter 1, "From Zero to One", and Chapter 2, "Combinational Logic Design".'
  - 'N. Nisan and S. Schocken, The Elements of Computing Systems, 2nd edition. MIT Press, 2021. Chapter 1, "Boolean Logic".'
  - 'N. H. E. Weste and D. M. Harris, CMOS VLSI Design: A Circuits and Systems Perspective, 4th edition. Addison-Wesley, 2011. Chapter 1, "Introduction" (the CMOS inverter and NAND gate).'
  - 'C. E. Shannon, "A Symbolic Analysis of Relay and Switching Circuits", Transactions of the AIEE, vol. 57, 1938.'
---

## Two values are enough

A computer stores and moves information as [[signal]]s that are either high or low. We call
them 1 and 0. One such value is a [[bit]]. Why only two values? Because two values are easy to
tell apart, even when the voltage is noisy. A circuit only has to decide "near the supply" or
"near ground".

You saw this in {{L00-switches}}. Two switches in series light the lamp only when both are closed.
Two switches in parallel light it when either one is closed. In 1938, Claude Shannon showed that
such switch circuits follow the rules of Boolean algebra. That idea is the base of every digital
computer.

## Transistors are switches

A modern chip uses [[transistor]]s as its switches. In [[CMOS]], an nMOS transistor conducts
when its input is 1, and a pMOS transistor conducts when its input is 0. A gate has a
[[pull-up network]] of pMOS transistors to the supply and a [[pull-down network]] of nMOS
transistors to ground. For every input, exactly one of the two networks conducts.

Diagrams draw a transistor flat, as a switch. A real one today is a small 3D shape: a thin fin or a
stack of sheets that the gate wraps around. Chapter 11 tells why the shape changed. For the logic,
only the switch matters.

The [[NAND]] gate in {{L00-cmos}} needs only 4 transistors. It is also a [[universal gate]]: you
can build every other gate from NAND alone. That is why this game counts every circuit in NAND
gates.

## Gates from NAND

A [[truth table]] lists the output of a circuit for every input. It is the complete description
of a combinational circuit, so the tests in this game check truth tables.

- [[NOT]] is a NAND with both inputs tied together ({{L01-not}}).
- [[AND]] is NAND followed by NOT ({{L01-and}}).
- [[OR]] is a NAND of the two inputs, each inverted first ({{L01-or}}). This is one of
  [[De Morgan's laws]].
- [[XOR]] gives 1 when its inputs differ. Four NAND gates are enough ({{L01-xor}}).

## Building blocks

With [[Boolean algebra]] you can turn any truth table into gates: write a [[SOP]] (an OR of
ANDs), then simplify it. Some patterns are so common that they get their own names:

- A [[MUX]] picks one of its inputs with a [[select line]] ({{L03-mux2}}). It is the "if" of
  hardware.
- A [[decoder]] turns a number into [[one-hot]] signals: exactly one output is 1
  ({{L03-dec2}}).
- An [[encoder]] does the opposite ({{L03-enc4}}).

All of these are [[combinational logic]]: the outputs depend only on the inputs of now, not on
the past. Memory comes later, in Chapter 3.
