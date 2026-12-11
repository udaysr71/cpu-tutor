; Sum the 16 bytes of a 4 × 4 table into R0. The table is stored row by row at 80–8F:
; row 0 at 80–83, row 1 at 84–87, and so on. This program reads it column by column.
        LDI R0, 0
        LDI R1, 0x80      ; R1 = the address to read
loop:   LD R3, [R1]
        ADD R0, R3
        LDI R3, 4
        ADD R1, R3        ; the next row, same column
        LDI R3, 0x90
        CMP R1, R3
        JNC loop          ; still inside the table
        LDI R3, 0x0F
        SUB R1, R3        ; back to row 0, next column
        LDI R3, 0x84
        CMP R1, R3
        JNZ loop
        HALT
