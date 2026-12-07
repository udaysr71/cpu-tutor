; Wait until switch 7 is on. Then show switches 6-0 on the display.
        LDI R1, 0xF0
        LDI R2, 0x80
wait:   LD R0, [R1]       ; read the switches
        MOV R3, R0
        AND R3, R2        ; Z = 1 while switch 7 is off
        JZ wait
        LDI R2, 0x7F
        AND R0, R2        ; keep switches 6-0
        LDI R1, 0xF2
        ST [R1], R0
        HALT
