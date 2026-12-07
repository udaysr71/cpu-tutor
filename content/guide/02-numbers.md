---
id: numbers
title: Numbers and arithmetic
levels: [L04, L05, L06]
sources:
  - 'S. L. Harris and D. M. Harris, Digital Design and Computer Architecture, RISC-V Edition. Morgan Kaufmann, 2022. Section 1.4, "Number Systems", and Section 5.2, "Arithmetic Circuits".'
  - 'R. E. Bryant and D. R. O''Hallaron, Computer Systems: A Programmer''s Perspective, 3rd edition. Pearson, 2016. Chapter 2, "Representing and Manipulating Information".'
  - 'D. A. Patterson and J. L. Hennessy, Computer Organization and Design: The Hardware/Software Interface, RISC-V Edition, 2nd edition. Morgan Kaufmann, 2021. Chapter 3, "Arithmetic for Computers".'
---

## A byte is a number

Eight bits make a [[byte]]. Read as [[binary]], a byte is a number from 0 to 255: each place is
worth twice the place to its right. The leftmost bit is the [[MSB]] and the rightmost bit is the
[[LSB]] ({{L04-msb}}). Four bits make a [[nibble]], which is one hex digit: that is why programmers
write bytes as two hex digits.

To make a small number wider, add zeros on the left: [[zero extension]] ({{L04-zext}}).

## Negative numbers

The same eight bits can also mean a [[signed]] number. Almost every computer uses
[[two's complement]]: the MSB is worth −128 in place of +128. So 1111 1111 is −1, and the
[[range]] of a signed byte is −128 to 127. To negate a number, invert every bit (the
[[one's complement]], {{L04-ones}}), then add 1.

Two's complement has one great property: addition does not care. The same adder gives the right
answer for unsigned and for signed numbers. Only the meaning of the result, and of its flags,
changes. To widen a signed number, copy the sign bit to the left: [[sign extension]]
({{L04-boss}}).

## Adders

A [[half adder]] adds two bits: the [[sum]] is A XOR B and the [[carry]] is A AND B
({{L05-half}}). A [[full adder]] also adds a [[carry-in]] ({{L05-full}}). Chain eight full adders,
each [[carry-out]] into the next carry-in, and you have a [[ripple-carry adder]] ({{L05-add4}},
{{L05-add8}}). It is simple and small, but slow: the carry may have to ripple through every bit.
A [[carry-lookahead adder]] computes all the carries in parallel, at the cost of more gates
({{L05-cla}}).

Subtraction is addition: A − B = A + (NOT B) + 1. One adder with an XOR on each B input and the
carry-in set to 1 is a [[subtractor]].

## Flags

After an addition the CPU keeps a few bits about the result:

- the [[carry flag]]: the unsigned result did not fit in 8 bits. After a subtraction, your CPU
  sets C = 1 when there was no borrow (A ≥ B), as ARM does; x86 sets it the other way round, so
  always check the convention of the CPU you program;
- the [[overflow flag]]: the signed result did not fit;
- the [[zero flag]] and the [[negative flag]].

They are not the same thing. 200 + 100 sets carry (300 > 255) but not overflow (−56 + 100 = 44 is
fine as signed numbers). 100 + 100 sets overflow (200 > 127) but not carry. A [[comparator]] is a
subtraction that keeps only the flags.

## Shifts and the ALU

A [[logical shift]] moves bits left or right and fills with 0 ({{L06-shl}}, {{L06-shr}}). A left
shift multiplies by 2. An [[arithmetic shift]] to the right copies the sign bit, so it divides a
signed number by 2 ({{L06-asr}}). A [[rotate]] puts the bit that falls out back in at the other
end ({{L06-rol}}).

The [[ALU]] puts all of this together: it computes every operation at the same time, and an
[[op code]] picks one result with a MUX ({{L06-boss}}). The flags go to a [[status register]],
where later instructions can read them.
