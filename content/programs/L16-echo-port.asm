; Show the switches on the LEDs and on the display.
        LDI R1, 0xF0
        LD R0, [R1]       ; read the switches
        LDI R1, 0xF0
        ST [R1], R0       ; write the LEDs
        LDI R1, 0xF2
        ST [R1], R0       ; write the display
        HALT
