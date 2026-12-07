; sum = 0; for (i = 1; i <= n; i++) sum = sum + i;   n is at 80, sum goes to 90.
        LDI R3, 0x80
        LD R2, [R3]       ; R2 = n
        LDI R0, 0         ; R0 = sum
        LDI R1, 1         ; R1 = i
        LDI R3, 1
loop:   CMP R2, R1        ; C = 1 when n >= i
        JNC done
        ADD R0, R1        ; sum = sum + i
        ADD R1, R3        ; i++
        JMP loop
done:   LDI R3, 0x90
        ST [R3], R0
        HALT
