import {
  MAX_DNS_MESSAGE_BYTES,
  encodeTxtQuery,
  parseTxtAnswers
} from "@/lib/domain-proof/dns-message";

/*
 * The DNS wire format (RFC 1035) of the proof of a domain: messages built here byte by byte, as
 * a resolver sends them, and as a lying or broken one could.
 */

const NAME = "_sattleme.cafedulac.ch";

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

/** A name in labels, ended by the root's 0. */
function nameBytes(name: string): number[] {
  return [...name.split(".").flatMap((label) => [label.length, ...ascii(label)]), 0];
}

/** A pointer to the name at `offset` (RFC 1035 §4.1.4). */
function pointer(offset: number): number[] {
  return [0xc0 | (offset >> 8), offset & 0xff];
}

/** The data of a TXT record: each string after its length. */
function txt(...strings: string[]): number[] {
  return strings.flatMap((text) => [text.length, ...ascii(text)]);
}

/** A resource record: its owner's name (bytes), type, class IN, a TTL of 300 s, its data. */
function record(owner: number[], type: number, data: number[]): number[] {
  return [...owner, 0, type, 0, 1, 0, 0, 1, 44, data.length >> 8, data.length & 0xff, ...data];
}

type Message = {
  id?: number;
  /** QR, RD, RA and no error, by default. */
  flags?: number;
  questions?: number;
  question?: string;
  qtype?: number;
  answers?: number[][];
};

/** A message: its header, its question, then `answers`. */
function message({
  id = 0,
  flags = 0x8180,
  questions = 1,
  question = NAME,
  qtype = 16,
  answers = []
}: Message = {}): Uint8Array {
  return new Uint8Array([
    id >> 8,
    id & 0xff,
    flags >> 8,
    flags & 0xff,
    0,
    questions,
    0,
    answers.length,
    0,
    0,
    0,
    0,
    ...nameBytes(question),
    0,
    qtype,
    0,
    1,
    ...answers.flat()
  ]);
}

/** Where the answers start: after the header and the question of `name`. */
function answersStart(name: string = NAME): number {
  return 12 + nameBytes(name).length + 4;
}

describe("encodeTxtQuery", () => {
  it("asks for the TXT records of the name, ID 0, recursion desired", () => {
    expect([...encodeTxtQuery("a.ch")]).toEqual([
      ...[0, 0, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0],
      ...[1, 0x61, 2, 0x63, 0x68, 0],
      ...[0, 16, 0, 1]
    ]);
  });

  it("refuses a name it cannot write", () => {
    expect(() => encodeTxtQuery("")).toThrow();
    expect(() => encodeTxtQuery("a..ch")).toThrow();
    expect(() => encodeTxtQuery(`${"a".repeat(64)}.ch`)).toThrow();
    expect(() =>
      encodeTxtQuery(Array.from({ length: 5 }, () => "a".repeat(63)).join("."))
    ).toThrow();
    expect(() => encodeTxtQuery("café.ch")).toThrow();
    expect(() => encodeTxtQuery("a b.ch")).toThrow();
    // The longest name: 255 bytes with its length octets and the root.
    const longest = [...Array.from({ length: 3 }, () => "a".repeat(63)), "a".repeat(61)].join(".");
    expect(encodeTxtQuery(longest).length).toBe(12 + 255 + 4);
  });
});

describe("parseTxtAnswers", () => {
  it("gives every TXT record of the name, its owner named by a pointer to the question", () => {
    const answers = [
      record(pointer(12), 16, txt("v=spf1 -all")),
      record(pointer(12), 16, txt("sattleme-domain-verification=ab12"))
    ];
    expect(parseTxtAnswers(message({ answers }), NAME)).toEqual([
      "v=spf1 -all",
      "sattleme-domain-verification=ab12"
    ]);
  });

  it("joins the strings of one record, and reads an owner written out", () => {
    const answers = [record(nameBytes(NAME), 16, txt("sattleme-domain-", "verification=ab12"))];
    expect(parseTxtAnswers(message({ answers }), NAME)).toEqual([
      "sattleme-domain-verification=ab12"
    ]);
  });

  it("reads names in any case, as DNS compares them", () => {
    const answers = [record(nameBytes("_SATTLEME.CafeDuLac.CH"), 16, txt("proof"))];
    expect(parseTxtAnswers(message({ question: "_sattleme.CAFEDULAC.ch", answers }), NAME)).toEqual(
      ["proof"]
    );
  });

  it("follows a CNAME to the records of the name it leads to, and only those", () => {
    const cname = record(pointer(12), 5, nameBytes("proof.host.example"));
    // The alias's target, written in the CNAME's data: its owner's name 2 bytes, then 10.
    const target = answersStart() + 12;
    const answers = [
      cname,
      record(pointer(target), 16, txt("sattleme-domain-verification=ab12")),
      // Another name's record, in the same answer: not the name's.
      record(nameBytes("other.example"), 16, txt("not this one"))
    ];
    expect(parseTxtAnswers(message({ answers }), NAME)).toEqual([
      "sattleme-domain-verification=ab12"
    ]);
  });

  it("leaves aside the records of other types", () => {
    const answers = [record(pointer(12), 1, [192, 0, 2, 1]), record(pointer(12), 16, txt("proof"))];
    expect(parseTxtAnswers(message({ answers }), NAME)).toEqual(["proof"]);
  });

  it("gives no record for a name without any, or that does not exist (NXDOMAIN)", () => {
    expect(parseTxtAnswers(message(), NAME)).toEqual([]);
    expect(parseTxtAnswers(message({ flags: 0x8183 }), NAME)).toEqual([]);
    // An empty TXT record: one value, empty.
    expect(parseTxtAnswers(message({ answers: [record(pointer(12), 16, [])] }), NAME)).toEqual([
      ""
    ]);
  });

  it("refuses an answer that is not a whole answer to the question asked", () => {
    const answers = [record(pointer(12), 16, txt("proof"))];
    const whole = message({ answers });
    expect(parseTxtAnswers(whole, NAME)).toEqual(["proof"]);
    // Truncated (TC): the rest is missing.
    expect(parseTxtAnswers(message({ flags: 0x8380, answers }), NAME)).toBeNull();
    // An error of the resolver (SERVFAIL, REFUSED).
    expect(parseTxtAnswers(message({ flags: 0x8182 }), NAME)).toBeNull();
    expect(parseTxtAnswers(message({ flags: 0x8185 }), NAME)).toBeNull();
    // Another ID than the query's, a query rather than an answer, another opcode.
    expect(parseTxtAnswers(message({ id: 1, answers }), NAME)).toBeNull();
    expect(parseTxtAnswers(message({ flags: 0x0100, answers }), NAME)).toBeNull();
    expect(parseTxtAnswers(message({ flags: 0x8980, answers }), NAME)).toBeNull();
    // Another question: another name, another type, or none.
    expect(
      parseTxtAnswers(message({ question: "_sattleme.evil.example", answers }), NAME)
    ).toBeNull();
    expect(parseTxtAnswers(message({ qtype: 1, answers }), NAME)).toBeNull();
    expect(parseTxtAnswers(message({ questions: 0 }), NAME)).toBeNull();
    expect(parseTxtAnswers(message({ questions: 2, answers }), NAME)).toBeNull();
    // Cut short anywhere.
    for (const length of [0, 5, 11, 20, whole.length - 1]) {
      expect(parseTxtAnswers(whole.subarray(0, length), NAME)).toBeNull();
    }
  });

  it("refuses names whose pointers loop or lead forward", () => {
    const start = answersStart();
    // A label, then a pointer back to that label: the name would never end.
    const looping = [...message(), ...[1, 0x61, ...pointer(start)], 0, 16, 0, 1, 0, 0, 1, 44, 0, 0];
    looping[7] = 1;
    expect(parseTxtAnswers(new Uint8Array(looping), NAME)).toBeNull();
    // A pointer to itself.
    const itself = message({ answers: [record(pointer(start), 16, txt("proof"))] });
    expect(parseTxtAnswers(itself, NAME)).toBeNull();
    // A pointer to a name written after it, the second record's: never read.
    const later = record(pointer(start + 18), 16, txt("proof"));
    expect(later).toHaveLength(18);
    const forward = message({ answers: [later, record(nameBytes(NAME), 16, txt("x"))] });
    expect(parseTxtAnswers(forward, NAME)).toBeNull();
    // The label types RFC 1035 leaves unused (0x40, 0x80).
    const reserved = message({ answers: [record([0x40, 0x0c], 16, txt("proof"))] });
    expect(parseTxtAnswers(reserved, NAME)).toBeNull();
  });

  it("refuses a record whose data runs past its end or the message's", () => {
    // A string longer than the record's data.
    const overrun = record(pointer(12), 16, [10, ...ascii("proof")]);
    expect(parseTxtAnswers(message({ answers: [overrun] }), NAME)).toBeNull();
    // A data length past the message.
    const past = [...record(pointer(12), 16, txt("proof"))];
    past[11] = 200;
    expect(parseTxtAnswers(message({ answers: [past] }), NAME)).toBeNull();
    // A CNAME whose name does not fill its data.
    const cname = record(pointer(12), 5, [...nameBytes("proof.host.example"), 0]);
    expect(parseTxtAnswers(message({ answers: [cname] }), NAME)).toBeNull();
    // More answers announced than the message holds.
    const announced = message({ answers: [record(pointer(12), 16, txt("proof"))] });
    announced[7] = 2;
    expect(parseTxtAnswers(announced, NAME)).toBeNull();
  });

  it("refuses a message longer than any proof's answer", () => {
    const filler = record(pointer(12), 16, txt("x".repeat(255)));
    const answers = Array.from({ length: 63 }, () => filler);
    const long = message({ answers });
    expect(long.length).toBeGreaterThan(MAX_DNS_MESSAGE_BYTES);
    expect(parseTxtAnswers(long, NAME)).toBeNull();
    // As many records, shorter: read.
    const short = message({ answers: answers.map(() => record(pointer(12), 16, txt("x"))) });
    expect(parseTxtAnswers(short, NAME)).toHaveLength(63);
  });
});
