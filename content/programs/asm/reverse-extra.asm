      LDI R3, 0x80
      LD R2, [R3]
      LDI R0, 0x81
      LDI R3, 1
      PUSH R2
pushes: LD R1, [R0]
      PUSH R1
      ADD R0, R3
      SUB R2, R3
      JNZ pushes
      LDI R0, 0x80
      LD R2, [R0]
      LDI R0, 0x81
pops: POP R1
      ST [R0], R1
      ADD R0, R3
      SUB R2, R3
      JNZ pops
      HALT
