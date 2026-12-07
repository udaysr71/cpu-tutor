; Sort the 8 bytes at 80-87 from small to large (unsigned). Bubble sort: 7 passes of 7 pairs.
        LDI R3, 7         ; passes left
outer:  PUSH R3           ; save the pass counter
        LDI R0, 0x80      ; R0 points at the first byte of a pair
        LDI R3, 7
        PUSH R3           ; pairs left in this pass
inner:  LD R1, [R0]       ; a
        LDI R3, 1
        ADD R0, R3
        LD R2, [R0]       ; b, the next byte
        CMP R2, R1        ; C = 1 when b >= a: the pair is in order
        JNC noswap
        ST [R0], R1
        SUB R0, R3
        ST [R0], R2
        ADD R0, R3
noswap: POP R3
        LDI R1, 1
        SUB R3, R1
        PUSH R3
        JNZ inner
        POP R3            ; drop the pair counter
        POP R3            ; the pass counter
        LDI R1, 1
        SUB R3, R1
        JNZ outer
        HALT
