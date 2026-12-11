; Row by row, but the loop stops one byte early: 8F is never added.
        LDI R0, 0
        LDI R1, 0x80
loop:   LD R3, [R1]
        ADD R0, R3
        LDI R3, 1
        ADD R1, R3
        LDI R3, 0x8F
        CMP R1, R3
        JNZ loop
        HALT
