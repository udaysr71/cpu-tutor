; R0 = the number of 1 bits in the byte at address 80.
; SHR moves the bits right; C gets the bit that falls out.
        LDI R2, 0x80
        LD R1, [R2]       ; R1 = the byte
        LDI R0, 0         ; R0 = count of 1 bits
loop:   ; your loop here
        HALT
