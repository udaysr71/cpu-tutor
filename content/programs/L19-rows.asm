; Sum the 4 × 4 table at 80–8F row by row: the addresses go up one at a time, so each line
; the cache loads is used 4 times before it is replaced.
        LDI R0, 0
        LDI R1, 0x80
loop:   LD R3, [R1]
        ADD R0, R3
        LDI R3, 1
        ADD R1, R3
        LDI R3, 0x90
        CMP R1, R3
        JNZ loop
        HALT
