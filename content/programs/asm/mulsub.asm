      LDI R0, 0x80
      LD R1, [R0]
      LDI R0, 0x81
      LD R2, [R0]
      CALL mul
      MOV R0, R3
      PUSH R0
      LDI R0, 0x82
      LD R1, [R0]
      LDI R0, 0x83
      LD R2, [R0]
      CALL mul
      POP R0
      ADD R0, R3
      LDI R1, 0x90
      ST [R1], R0
      HALT
mul:  PUSH R0
      LDI R3, 0
mloop: LDI R0, 0
      CMP R2, R0
      JZ mdone
      ADD R3, R1
      LDI R0, 1
      SUB R2, R0
      JMP mloop
mdone: POP R0
      RET
