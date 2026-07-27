OUTPUT_ARCH(riscv)
ENTRY(_start)

SECTIONS
{
  . = 0x80200000;
  __kernel_start = .;

  .text : ALIGN(4K)
  {
    KEEP(*(.text.init))
    *(.text .text.*)
  }

  .user : ALIGN(4K)
  {
    __user_code_start = .;
    KEEP(*(.user))
    __user_code_end = .;
  }

  .rodata : ALIGN(4K)
  {
    *(.rodata .rodata.*)
  }

  .data : ALIGN(4K)
  {
    *(.data .data.*)
  }

  .bss : ALIGN(4K)
  {
    __bss_start = .;
    *(.bss .bss.*)
    *(COMMON)
    __bss_end = .;
  }

  . = ALIGN(4K);
  __kernel_end = .;

  /DISCARD/ :
  {
    *(.eh_frame)
    *(.eh_frame_hdr)
  }
}

