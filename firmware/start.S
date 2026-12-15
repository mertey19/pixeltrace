.section .text.start,"ax"
.global _start
.type _start, @function
_start:
    la sp, __stack_top
    call main
    ebreak
.size _start, . - _start
