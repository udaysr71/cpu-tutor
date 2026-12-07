        LDI R0, 0
        LDI R1, 5
start:  ADD R0, R1
        LDI R2, 1
        SUB R1, R2
        JNZ start
        CALL show
        HALT
show:   LDI R3, 0xF2
        ST [R3], R0
        RET
        .org 0x80
table:  .byte 1, 2, 3
