#include <stdint.h>

__attribute__((section(".screen")))
volatile uint8_t framebuffer[128 * 96];

int main(void) {
    for (unsigned y = 0; y < 96; ++y) {
        for (unsigned x = 0; x < 128; ++x) {
            unsigned tile = (x >> 3) ^ (y >> 3);
            framebuffer[(y << 7) + x] = (tile & 1) ? 243 : 44;
        }
    }
    return 0;
}
