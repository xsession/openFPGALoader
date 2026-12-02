import type { OperationForm } from './types.js';

const addValue = (args: string[], flag: string, value: string | undefined) => {
  if (value !== undefined && String(value).trim() !== '') args.push(flag, String(value).trim());
};
const addFlag = (args: string[], flag: string, enabled: boolean) => {
  if (enabled) args.push(flag);
};

export function buildOpenFpgaArgs(form: OperationForm): string[] {
  const args: string[] = [];

  addValue(args, '--altsetting', form.altsetting);
  addValue(args, '--secondary-bitstream', form.secondaryBitstream);
  addValue(args, '--board', form.board);
  addValue(args, '--bridge', form.bridge);
  addValue(args, '--cable', form.cable);
  addValue(args, '--status-pin', form.statusPin);
  addFlag(args, '--invert-read-edge', form.invertReadEdge);
  addValue(args, '--vid', form.vid);
  addValue(args, '--pid', form.pid);
  addValue(args, '--cable-index', form.cableIndex);
  addValue(args, '--busdev-num', form.busdevNum);
  addValue(args, '--usb-serial-num', form.usbSerialNum);
  addValue(args, '--ftdi-serial', form.ftdiSerial);
  addValue(args, '--ftdi-channel', form.ftdiChannel);
  addValue(args, '--device', form.device);
  addFlag(args, '--detect', form.detect);
  addFlag(args, '--detect-external-flash', form.detectExternalFlash);
  addFlag(args, '--dfu', form.dfu);

  if (form.programMode !== 'auto') args.push(`--${form.programMode}`);
  if (form.programMode === 'dump-flash') addValue(args, '--dump-format', form.dumpFormat);

  addFlag(args, '--bulk-erase', form.bulkErase);
  addFlag(args, '--enable-quad', form.quadMode === 'enable');
  addFlag(args, '--disable-quad', form.quadMode === 'disable');
  addValue(args, '--target-flash', form.targetFlash === 'primary' ? '' : form.targetFlash);
  addFlag(args, '--external-flash', form.externalFlash);
  addValue(args, '--external-flash-type', form.externalFlashType);
  addValue(args, '--file-size', form.fileSize === '0' ? '' : form.fileSize);
  addValue(args, '--file-type', form.fileType);
  addValue(args, '--flash-sector', form.flashSector);
  addValue(args, '--fpga-part', form.fpgaPart);
  addValue(args, '--freq', form.freq);
  addValue(args, '--index-chain', form.indexChain);
  for (const dev of form.miscDevices) addValue(args, '--misc-device', dev);
  addValue(args, '--ip', form.ip);
  addValue(args, '--offset', form.offset === '0' ? '' : form.offset);
  addValue(args, '--pins', form.pins);
  addValue(args, '--probe-firmware', form.probeFirmware);
  addFlag(args, '--skip-probe-firmware-upload', form.skipProbeFirmwareUpload);
  addFlag(args, '--xpcu-direct-xp2-firmware', form.xpcuDirectXp2Firmware);
  addValue(args, '--protect-flash', form.protectFlash);
  addFlag(args, '--quiet', form.quiet);
  addFlag(args, '--reset', form.reset);
  addFlag(args, '--scan-usb', form.scanUsb);
  addFlag(args, '--skip-load-bridge', form.skipLoadBridge);
  addFlag(args, '--skip-reset', form.skipReset);
  addFlag(args, '--spi', form.spi);
  addFlag(args, '--unprotect-flash', form.unprotectFlash);
  addFlag(args, '--verbose', form.verbose);
  addValue(args, '--verbose-level', form.verboseLevel === '0' ? '' : form.verboseLevel);
  addFlag(args, '--force-terminal-mode', form.forceTerminalMode);
  addFlag(args, '--verify', form.verify);
  addFlag(args, '--xvc', form.xvc);
  addValue(args, '--port', form.port === '3721' ? '' : form.port);
  addValue(args, '--mcufw', form.mcufw);
  addFlag(args, '--conmcu', form.conmcu);
  addFlag(args, '--read-dna', form.readDna);
  addFlag(args, '--read-xadc', form.readXadc);
  addValue(args, '--read-register', form.readRegister);
  addValue(args, '--user-flash', form.userFlash);

  if (form.bitstream.trim()) args.push(form.bitstream.trim());
  return args;
}

export function quoteCommand(executable: string, args: string[]): string {
  const quote = (part: string) => /^[A-Za-z0-9_./:\+-]+$/.test(part) ? part : `"${part.replace(/"/g, '\\"')}"`;
  return [executable, ...args].map(quote).join(' ');
}
