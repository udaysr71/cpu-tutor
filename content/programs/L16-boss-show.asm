; Show each new switch value on the display. Stop when the switches read FF.
        LDI R1, 0xF0
        LDI R2, 0xF2
        LD R0, [R1]       ; R0 = the value on the display
        ST [R2], R0
loop:   LD R3, [R1]
        CMP R3, R0
        JZ loop           ; no change: read again
        MOV R0, R3
        LDI R3, 0xFF
        CMP R0, R3
        JZ done
        ST [R2], R0
        JMP loop
done:   HALT
