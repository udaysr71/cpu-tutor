        LDI R1, 0xF0
        LD R0, [R1]
        LDI R2, 0x7F
        AND R0, R2
        LDI R1, 0xF2
        ST [R1], R0
        HALT
