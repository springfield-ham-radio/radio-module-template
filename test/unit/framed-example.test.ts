import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RadioFraming } from '@springfield/ham-radio-api';
import { SchemaValidator, applyExtracts, createFrameCodec } from '@springfield/ham-radio-utils';
import { describe, expect, it } from 'vitest';

const rootDirectory = join(dirname(fileURLToPath(import.meta.url)), '../..');
const validator = new SchemaValidator();

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(rootDirectory, relativePath), 'utf8'));
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.replaceAll(/\s+/g, '');
  const out = new Uint8Array(normalized.length / 2);

  for (let index = 0; index < out.length; index++) {
    out[index] = Number.parseInt(normalized.slice(index * 2, index * 2 + 2), 16);
  }

  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
}

describe('examples/framed-radio.json (ADR 0014)', () => {
  const config = readJson('examples/framed-radio.json') as {
    framing: RadioFraming;
    firmware: { match: { prefix: string }; variable: string };
    readMemory: Array<{ extract?: Record<string, { offset: number; length: number; type: string; trim?: string }> }>;
  };

  it('passes SchemaValidator with no errors', () => {
    const result = validator.validateRadioProtocol(config);
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    expect(result.errors).toBeUndefined();
  });

  it('matches ADR 0014 section 6.3 golden encode/decode vectors', () => {
    const codec = createFrameCodec(config.framing);

    const helloPayload = hexToBytes('14 05 04 00 01 02 03 04');
    const helloWire = hexToBytes('ab cd 08 00 02 69 10 e6 2f 93 0e 44 fd 75 dc ba');

    expect(bytesToHex(codec.encode(helloPayload))).toBe(bytesToHex(helloWire));

    const replyWire = hexToBytes(
      'ab cd 14 00 03 69 14 e6 45 a4 52 72 0f 05 e4 6e 20 32 e9 80 16 6c 14 e6 78 65 dc ba',
    );
    const decoder = codec.createDecoder();
    const { frames, error } = decoder.push(replyWire);

    expect(error).toBeUndefined();
    expect(frames).toHaveLength(1);

    const payload = frames[0]?.payload;
    expect(payload).toBeDefined();

    const prefix = payload!.slice(0, 4);
    expect(bytesToHex(prefix)).toBe('15 05 00 00');

    const extractRule = config.readMemory[0]?.extract?.firmwareVersion;
    expect(extractRule).toBeDefined();

    const extracted = applyExtracts(payload!, { firmwareVersion: extractRule! });
    expect(extracted.firmwareVersion).toBe('k5_2.01.31');
    expect(String(extracted.firmwareVersion).startsWith(config.firmware.match.prefix)).toBe(true);
  });
});
