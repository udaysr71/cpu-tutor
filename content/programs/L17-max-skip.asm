; [90] = the largest of N bytes from 81 (unsigned). N is at 80, and N >= 1.
        LDI R3, 0x80
        LD R2, [R3]       ; R2 = items left
        LDI R1, 0x82      ; R1 = pointer
        LD R0, [R1]       ; R0 = the largest so far: the first item
loop:   LDI R3, 1
        SUB R2, R3        ; one item done
        JZ done
        ADD R1, R3
        LD R3, [R1]
        CMP R0, R3        ; C = 1 when R0 >= the item
        JC loop
        MOV R0, R3        ; a new largest item
        JMP loop
done:   LDI R3, 0x90
        ST [R3], R0
        HALT
