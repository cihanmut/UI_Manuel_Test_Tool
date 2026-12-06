import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { credentialKeys, parseEnvFile, readCredentials } from '../src/auth/credentials.js';

describe('credentialKeys', () => {
  it('ürün ve ortamdan büyük harfli anahtar üretir', () => {
    expect(credentialKeys('seffaflik', 'test')).toEqual({
      username: 'SEFFAFLIK_TEST_KULLANICI',
      password: 'SEFFAFLIK_TEST_SIFRE',
    });
    expect(credentialKeys('gop_ekrani', 'canli').password).toBe('GOP_EKRANI_CANLI_SIFRE');
  });
});

describe('parseEnvFile', () => {
  it('yorumları, boş satırları, tırnakları, BOM ve CRLF satır sonlarını işler', () => {
    const text = '﻿# yorum\r\n\r\nA=1\r\nB = "iki # kelime"\r\nC=\'tek\'\r\nD=x=y=z\r\nE=deger # yorum\r\nexport F=g\r\nbozuk satir\r\nG=\r\n';
    expect(parseEnvFile(text)).toEqual({
      A: '1',
      B: 'iki # kelime',
      C: 'tek',
      D: 'x=y=z',
      E: 'deger',
      F: 'g',
      G: '',
    });
  });

  it('şifredeki özel karakterleri korur', () => {
    expect(parseEnvFile('S="p@ss w#rd!"\nT=a#b')).toEqual({ S: 'p@ss w#rd!', T: 'a#b' });
  });
});

describe('readCredentials', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'ui-denetci-env-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('.env yoksa ortam değişkenlerini kullanır', () => {
    expect(readCredentials(dir, 'seffaflik', 'test', { SEFFAFLIK_TEST_KULLANICI: 'ali' })).toEqual({
      username: 'ali',
    });
  });

  it('.env önce gelir; boş değer yok sayılır ve ortam değişkenine bakılır', () => {
    writeFileSync(path.join(dir, '.env'), 'SEFFAFLIK_TEST_KULLANICI=veli\nSEFFAFLIK_TEST_SIFRE=\n');
    const env = { SEFFAFLIK_TEST_KULLANICI: 'ali', SEFFAFLIK_TEST_SIFRE: 'gizli' };
    expect(readCredentials(dir, 'seffaflik', 'test', env)).toEqual({ username: 'veli', password: 'gizli' });
  });

  it('başka ortamın değerini almaz', () => {
    writeFileSync(path.join(dir, '.env'), 'SEFFAFLIK_CANLI_KULLANICI=veli\nSEFFAFLIK_CANLI_SIFRE=x\n');
    expect(readCredentials(dir, 'seffaflik', 'test', {})).toEqual({});
  });
});
