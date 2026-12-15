//! A single decoder is used for execution and for assembly listings.
use std::fmt;

#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Op {
    Lui,
    Auipc,
    Jal,
    Jalr,
    Beq,
    Bne,
    Blt,
    Bge,
    Bltu,
    Bgeu,
    Lb,
    Lh,
    Lw,
    Lbu,
    Lhu,
    Sb,
    Sh,
    Sw,
    Addi,
    Slti,
    Sltiu,
    Xori,
    Ori,
    Andi,
    Slli,
    Srli,
    Srai,
    Add,
    Sub,
    Sll,
    Slt,
    Sltu,
    Xor,
    Srl,
    Sra,
    Or,
    And,
    Fence,
    Ecall,
    Ebreak,
}
use Op::*;

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub struct Instruction {
    pub op: Op,
    pub rd: u8,
    pub rs1: u8,
    pub rs2: u8,
    pub imm: u32,
}

pub const ABI: [&str; 32] = [
    "zero", "ra", "sp", "gp", "tp", "t0", "t1", "t2", "s0", "s1", "a0", "a1", "a2", "a3", "a4",
    "a5", "a6", "a7", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10", "s11", "t3", "t4",
    "t5", "t6",
];

fn sext(bits: u32, n: u32) -> u32 {
    ((bits << (32 - n)) as i32 >> (32 - n)) as u32
}

pub fn decode(w: u32) -> Option<Instruction> {
    let rd = ((w >> 7) & 31) as u8;
    let rs1 = ((w >> 15) & 31) as u8;
    let rs2 = ((w >> 20) & 31) as u8;
    let f3 = (w >> 12) & 7;
    let f7 = w >> 25;
    let i = sext(w >> 20, 12);
    let u = w & 0xfffff000;
    let (op, imm) = match w & 127 {
        0x37 => (Lui, u),
        0x17 => (Auipc, u),
        0x6f => (
            Jal,
            sext(
                ((w >> 31) << 20) | (w & 0xff000) | ((w >> 20 & 1) << 11) | ((w >> 21 & 1023) << 1),
                21,
            ),
        ),
        0x67 if f3 == 0 => (Jalr, i),
        0x63 => (
            match f3 {
                0 => Beq,
                1 => Bne,
                4 => Blt,
                5 => Bge,
                6 => Bltu,
                7 => Bgeu,
                _ => return None,
            },
            sext(
                ((w >> 31) << 12) | ((w >> 7 & 1) << 11) | ((f7 & 63) << 5) | ((rd as u32) & 30),
                13,
            ),
        ),
        0x03 => (
            match f3 {
                0 => Lb,
                1 => Lh,
                2 => Lw,
                4 => Lbu,
                5 => Lhu,
                _ => return None,
            },
            i,
        ),
        0x23 => (
            match f3 {
                0 => Sb,
                1 => Sh,
                2 => Sw,
                _ => return None,
            },
            sext((f7 << 5) | rd as u32, 12),
        ),
        0x13 => match (f3, f7) {
            (0, _) => (Addi, i),
            (2, _) => (Slti, i),
            (3, _) => (Sltiu, i),
            (4, _) => (Xori, i),
            (6, _) => (Ori, i),
            (7, _) => (Andi, i),
            (1, 0) => (Slli, rs2 as u32),
            (5, 0) => (Srli, rs2 as u32),
            (5, 32) => (Srai, rs2 as u32),
            _ => return None,
        },
        0x33 => (
            match (f3, f7) {
                (0, 0) => Add,
                (0, 32) => Sub,
                (1, 0) => Sll,
                (2, 0) => Slt,
                (3, 0) => Sltu,
                (4, 0) => Xor,
                (5, 0) => Srl,
                (5, 32) => Sra,
                (6, 0) => Or,
                (7, 0) => And,
                _ => return None,
            },
            0,
        ),
        0x0f if f3 == 0 => (Fence, w >> 20),
        0x73 if w == 0x73 => (Ecall, 0),
        0x73 if w == 0x100073 => (Ebreak, 0),
        _ => return None,
    };
    Some(Instruction {
        op,
        rd,
        rs1,
        rs2,
        imm,
    })
}

impl Instruction {
    pub fn assembly(self, pc: u32) -> String {
        let d = ABI[self.rd as usize];
        let a = ABI[self.rs1 as usize];
        let b = ABI[self.rs2 as usize];
        let i = self.imm as i32;
        let target = pc.wrapping_add(self.imm);
        let operands = match self.op {
            Lui | Auipc => format!("{d}, 0x{:x}", self.imm >> 12),
            Jal => format!("{d}, 0x{target:04x}"),
            Beq | Bne | Blt | Bge | Bltu | Bgeu => format!("{a}, {b}, 0x{target:04x}"),
            Jalr | Lb | Lh | Lw | Lbu | Lhu => format!("{d}, {i}({a})"),
            Sb | Sh | Sw => format!("{b}, {i}({a})"),
            Addi | Slti | Sltiu | Xori | Ori | Andi | Slli | Srli | Srai => {
                format!("{d}, {a}, {i}")
            }
            Fence => format!("0x{:03x}", self.imm),
            Ecall | Ebreak => String::new(),
            _ => format!("{d}, {a}, {b}"),
        };
        format!("{} {operands}", self.op).trim_end().to_owned()
    }
}

impl fmt::Display for Op {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&format!("{self:?}").to_ascii_lowercase())
    }
}

pub fn disassemble(w: u32, pc: u32) -> String {
    decode(w)
        .map(|ins| ins.assembly(pc))
        .unwrap_or_else(|| format!(".word 0x{w:08x}"))
}
