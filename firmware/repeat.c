#include <stdint.h>

__attribute__((section(".screen")))
volatile uint8_t framebuffer[128 * 96];

int main(void) {
    framebuffer[17 * 128 + 42] = 255;
    framebuffer[17 * 128 + 42] = 255;
    return 0;
}
