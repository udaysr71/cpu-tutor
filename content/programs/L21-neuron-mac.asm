; One neuron with the MAC unit: [90] = ReLU(x0*w0 + x1*w1 + x2*w2 + x3*w3).
; F4 = A, a write to F5 sets B and adds A × B to ACC, F6 reads ACC, a write to F7 clears ACC.
        LDI R1, 0xF7
        ST [R1], R0       ; ACC = 0
        LDI R2, 0x80      ; R2 points at x
next:   LD R0, [R2]       ; R0 = x
        LDI R1, 0xF4
        ST [R1], R0       ; A = x
        LDI R1, 4
        ADD R1, R2        ; R1 points at w
        LD R0, [R1]       ; R0 = w
        LDI R1, 0xF5
        ST [R1], R0       ; B = w: ACC = ACC + x × w
        LDI R1, 1
        ADD R2, R1        ; the next x
        LDI R1, 0x84
        CMP R2, R1
        JNZ next
        LDI R1, 0xF6
        LD R0, [R1]       ; R0 = ACC
        LDI R1, 0
        OR R0, R1         ; N = bit 7 of the sum
        JN neg
        JMP store
neg:    LDI R0, 0         ; ReLU
store:  LDI R1, 0x90
        ST [R1], R0
        HALT
