        LDI R1, 0xF0
        LDI R2, 0xF2
loop:   LD R0, [R1]
        LDI R3, 0xFF
        CMP R0, R3
        JZ done
        ST [R2], R0
        JMP loop
done:   HALT
