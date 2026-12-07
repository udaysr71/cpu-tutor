; R0 = the number of 1 bits in the byte at address 80.
        LDI R2, 0x80
        LD R1, [R2]       ; R1 = the byte
        LDI R0, 0         ; R0 = count of 1 bits
        LDI R2, 8         ; R2 = bits left
        LDI R3, 1
loop:   SHR R1            ; C = the bit that falls out
        JNC zero
        ADD R0, R3
zero:   SUB R2, R3
        JNZ loop
        HALT
