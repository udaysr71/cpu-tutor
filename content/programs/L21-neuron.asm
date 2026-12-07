; One neuron: [90] = ReLU(x0*w0 + x1*w1 + x2*w2 + x3*w3).
; x at 80-83 (0 to 15), w at 84-87 (signed bytes). Each product adds w to the sum x times.
        LDI R0, 0         ; R0 = sum
        LDI R1, 0x80      ; R1 points at x
next:   PUSH R1
        LD R2, [R1]       ; R2 = x, the loop counter
        LDI R3, 4
        ADD R1, R3
        LD R3, [R1]       ; R3 = w
mloop:  LDI R1, 0
        CMP R2, R1
        JZ mdone
        ADD R0, R3        ; sum = sum + w
        LDI R1, 1
        SUB R2, R1
        JMP mloop
mdone:  POP R1
        LDI R3, 1
        ADD R1, R3        ; the next x
        LDI R3, 0x84
        CMP R1, R3
        JNZ next
        LDI R3, 0
        OR R0, R3         ; N = bit 7 of the sum
        JN neg
        JMP store
neg:    LDI R0, 0         ; ReLU: a negative sum gives 0
store:  LDI R3, 0x90
        ST [R3], R0
        HALT
