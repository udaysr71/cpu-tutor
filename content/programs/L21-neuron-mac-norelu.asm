; No ReLU: a negative sum is stored as it is.
        LDI R1, 0xF7
        ST [R1], R0
        LDI R2, 0x80
next:   LD R0, [R2]
        LDI R1, 0xF4
        ST [R1], R0
        LDI R1, 4
        ADD R1, R2
        LD R0, [R1]
        LDI R1, 0xF5
        ST [R1], R0
        LDI R1, 1
        ADD R2, R1
        LDI R1, 0x84
        CMP R2, R1
        JNZ next
        LDI R1, 0xF6
        LD R0, [R1]
        LDI R1, 0x90
        ST [R1], R0
        HALT
