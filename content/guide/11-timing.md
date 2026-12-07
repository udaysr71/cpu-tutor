---
id: timing
title: Timing, testing and power
levels: [L05, L17, L19, L21]
sources:
  - 'N. H. E. Weste and D. M. Harris, CMOS VLSI Design: A Circuits and Systems Perspective, 4th edition. Addison-Wesley, 2011. Chapter 4, "Delay", Chapter 5, "Power", and Chapter 11, "Datapath Subsystems" (adders).'
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Section 3.5, "Timing of Sequential Logic", and Section 5.2.1 (carry-lookahead and prefix adders).'
  - 'P. M. Kogge and H. S. Stone, "A Parallel Algorithm for the Efficient Solution of a General Class of Recurrence Equations", IEEE Transactions on Computers, vol. C-22, no. 8, 1973.'
  - 'R. H. Dennard et al., "Design of Ion-Implanted MOSFET''s with Very Small Physical Dimensions", IEEE Journal of Solid-State Circuits, vol. SC-9, no. 5, 1974.'
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Section 1.5, "Trends in Power and Energy in Integrated Circuits".'
  - 'D. Hisamoto et al., "FinFET: A Self-Aligned Double-Gate MOSFET Scalable to 20 nm", IEEE Transactions on Electron Devices, vol. 47, no. 12, 2000.'
  - 'N. Loubet et al., "Stacked Nanosheet Gate-All-Around Transistor to Enable Scaling Beyond FinFET", Symposium on VLSI Technology, 2017.'
  - 'Intel, "Intel Reinvents Transistors Using New 3-D Structure", press release, 4 May 2011 (22 nm tri-gate transistors).'
  - 'Samsung Electronics, "Samsung Begins Chip Production Using 3nm Process Technology With GAA Architecture", press release, 30 June 2022.'
  - 'TSMC, "Logic Technology" pages on N2 (nanosheet transistors, volume production 2025) and A16 (Super Power Rail backside power delivery), tsmc.com, read 2026-12-07.'
  - 'Intel, "Intel Unveils Panther Lake Architecture: First AI PC Platform Built on 18A" (RibbonFET and PowerVia), Intel Newsroom, 2025.'
---

## The slowest path wins

Every gate takes time to change its output. The slowest path from one flip-flop to the next is the
[[critical path]]. Its delay, plus the [[setup time]], sets the shortest [[clock period]] and so the
highest [[frequency]]. In this game a path's delay is its depth in NANDs; on a chip, a gate is
slower when it drives more inputs or a long wire, and timing tools compute the delay of every path.

An adder shows the trade. In a ripple-carry adder the carry crosses every bit. A
[[carry-lookahead adder]] computes each carry from the [[generate]] and [[propagate]] signals of the
bits below it, so no carry waits for another ({{L05-cla}}). It costs more gates: speed costs area.
Fast CPUs use prefix adders (Kogge and Stone, 1973) whose depth grows only with the logarithm of
the width.

## Testing a design

A chip cannot be patched after it is made, so teams spend more time testing a design than writing
it. Each test row checks only the paths it uses. [[Test coverage]] measures how much of the
behavior the tests reach, and a [[corner case]] (the largest value, an empty queue) often hides the
last bugs ({{L17-tests}}). An 8-bit adder has 65,536 input pairs and can be tested exhaustively; a
64-bit adder cannot, so teams add random tests, corner cases and formal proofs.

## Memory takes time

A real RAM is clocked: it gives its data one or more cycles after the address, its
[[read latency]] ({{L19-clocked}}). A pipeline must wait for the data or find other work. Caches,
out-of-order execution and SMT are all ways to hide this wait.

## Power sets the limit

Each switching transistor charges a small capacitance: [[dynamic power]] is α × C × V² × f. Until the
mid-2000s, [[Dennard scaling]] let each new process lower the voltage with the size, so clocks
could rise at the same power per area. Then the voltage could not fall much further, and
[[leakage power]] grew. Clocks stopped rising; chips added cores, [[clock gating]] and [[DVFS]]
instead ({{L21-power}}). A modern chip cannot run all its transistors at full speed at once, so
designers spend power where it gives the most work.

## Better switches

Leakage also has a cause in the shape of the [[transistor]]. Its gate turns the channel under it on
and off. In a flat (planar) transistor, the gate touches the channel from the top only. When
channels became very short, the gate lost control, and current leaked through a switch that was off.

So chip makers changed the shape. In a FinFET, the channel stands up as a thin fin, and the gate
covers it on three sides; Intel shipped the first ones in 2011. In a gate-all-around (GAA)
transistor, the channel is a stack of thin flat sheets, and the gate surrounds each sheet. Samsung
started GAA production in 2022. TSMC started its 2 nm process (N2) with nanosheets in late 2025, and
Intel's 18A process followed in early 2026.

The wires changed too. Many layers of wires sit on top of the transistors, for signals and for
power. Backside power delivery moves the power wires under the transistors. The supply voltage
drops less on the way, and the top layers keep more room for signals. Intel's 18A has it (PowerVia),
and TSMC's A16 process adds it (Super Power Rail).

None of this changes the logic. An nMOS and a pMOS transistor are still switches, and a CMOS NAND
still has four of them. A better shape makes the switch turn off more fully and lets more switches
fit on a chip. Names like "3 nm" and "2 nm" are product names: no part of the transistor has that
size.
