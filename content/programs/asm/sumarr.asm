      LDI R3, 0x80
      LD R2, [R3]
      LDI R1, 0x81
      LDI R0, 0
loop: LDI R3, 0
      CMP R2, R3
      JZ done
      LD R3, [R1]
      ADD R0, R3
      LDI R3, 1
      ADD R1, R3
      SUB R2, R3
      JMP loop
done: LDI R3, 0x90
      ST [R3], R0
      HALT
