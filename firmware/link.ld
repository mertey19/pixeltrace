ENTRY(_start)
PHDRS {
    code PT_LOAD FLAGS(5);
    data PT_LOAD FLAGS(6);
    screen PT_LOAD FLAGS(6);
}
SECTIONS {
    . = 0x1000;
    .text : { KEEP(*(.text.start)) *(.text .text.*) } :code
    .rodata : { *(.rodata .rodata.*) } :code
    . = 0x8000;
    .data : { *(.data .data.* .sdata .sdata.*) } :data
    .bss (NOLOAD) : { *(.bss .bss.* .sbss .sbss.* COMMON) } :data
    . = 0x10000;
    .screen (NOLOAD) : { *(.screen) } :screen
    __stack_top = 0x20000;
    /DISCARD/ : { *(.comment .eh_frame) }
}
