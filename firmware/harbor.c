#include <stdint.h>

enum { WIDTH = 128, HEIGHT = 96 };
#include "harbor.inc"

_Alignas(4) volatile uint32_t stride = 127;
__attribute__((section(".screen")))
volatile uint8_t framebuffer[WIDTH * HEIGHT];

int main(void) {
    const uint32_t pitch = stride;
    if (pitch == 0 || pitch > WIDTH) return 1;

    const uint8_t *src = harbor;
    uint32_t row = 0;
    for (unsigned y = 0; y < HEIGHT; ++y) {
        for (unsigned x = 0; x < WIDTH; ++x) {
            framebuffer[row + x] = *src++;
        }
        row += pitch;
    }
    return 0;
}
