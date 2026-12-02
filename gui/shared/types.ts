export type ProgramMode = 'auto' | 'write-sram' | 'write-flash' | 'dump-flash';
export type QuadMode = '' | 'enable' | 'disable';
export type CatalogKind = 'boards' | 'cables' | 'fpga' | 'flash';

export interface OperationForm {
  bitstream: string;
  secondaryBitstream: string;
  board: string;
  cable: string;
  bridge: string;
  device: string;
  programMode: ProgramMode;
  offset: string;
  fileSize: string;
  fileType: string;
  fpgaPart: string;
  freq: string;
  indexChain: string;
  verify: boolean;
  reset: boolean;
  dfu: boolean;
  spi: boolean;
  altsetting: string;
  ip: string;
  port: string;
  pins: string;
  busdevNum: string;
  vid: string;
  pid: string;
  cableIndex: string;
  usbSerialNum: string;
  ftdiSerial: string;
  ftdiChannel: string;
  statusPin: string;
  invertReadEdge: boolean;
  detect: boolean;
  detectExternalFlash: boolean;
  scanUsb: boolean;
  dumpFormat: 'mcs' | 'bin';
  targetFlash: 'primary' | 'secondary' | 'both';
  externalFlash: boolean;
  externalFlashType: string;
  flashSector: string;
  protectFlash: string;
  unprotectFlash: boolean;
  bulkErase: boolean;
  quadMode: QuadMode;
  skipLoadBridge: boolean;
  skipReset: boolean;
  probeFirmware: string;
  skipProbeFirmwareUpload: boolean;
  xpcuDirectXp2Firmware: boolean;
  miscDevices: string[];
  quiet: boolean;
  verbose: boolean;
  verboseLevel: string;
  forceTerminalMode: boolean;
  xvc: boolean;
  mcufw: string;
  conmcu: boolean;
  readDna: boolean;
  readXadc: boolean;
  readRegister: string;
  userFlash: string;
}

export const defaultOperationForm: OperationForm = {
  bitstream: '', secondaryBitstream: '', board: '', cable: '', bridge: '', device: '',
  programMode: 'write-sram', offset: '0', fileSize: '0', fileType: '', fpgaPart: '',
  freq: '', indexChain: '', verify: false, reset: false, dfu: false, spi: false,
  altsetting: '', ip: '', port: '3721', pins: '', busdevNum: '', vid: '', pid: '',
  cableIndex: '', usbSerialNum: '', ftdiSerial: '', ftdiChannel: '', statusPin: '', invertReadEdge: false,
  detect: false, detectExternalFlash: false, scanUsb: false, dumpFormat: 'mcs',
  targetFlash: 'primary', externalFlash: false, externalFlashType: '', flashSector: '',
  protectFlash: '', unprotectFlash: false, bulkErase: false, quadMode: '', skipLoadBridge: false,
  skipReset: false, probeFirmware: '', skipProbeFirmwareUpload: false, xpcuDirectXp2Firmware: false,
  miscDevices: [], quiet: false, verbose: false, verboseLevel: '0', forceTerminalMode: false, xvc: false,
  mcufw: '', conmcu: false, readDna: false, readXadc: false, readRegister: '', userFlash: ''
};

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'stopped';

export interface JobSummary {
  id: string;
  status: JobStatus;
  command: string[];
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  exitCode?: number | null;
  signal?: string | null;
}

export interface JobEvent {
  type: 'stdout' | 'stderr' | 'status' | 'error' | 'meta';
  data: string;
  at: string;
}

export interface HealthResponse {
  executablePath: string;
  resolvedExecutable: string | null;
  available: boolean;
  version: string;
  platform: string;
}

export interface ScannedProgrammer {
  bus: string;
  device: string;
  vidPid: string;
  probeType: string;
  manufacturer: string;
  serial: string;
  product: string;
  openError: string;
  matchingCables: string[];
}

export interface ProgrammerScanResponse {
  programmers: ScannedProgrammer[];
  output: string;
  errorOutput: string;
  code: number | null;
  scanCommand: string[];
  cablesCommand: string[];
}

export interface DetectedFpga {
  index: number;
  idcode?: string;
  manufacturer?: string;
  family?: string;
  model?: string;
  type?: string;
  irlength?: string;
}

export interface ProgrammerDetectResponse {
  devices: DetectedFpga[];
  output: string;
  errorOutput: string;
  code: number | null;
  command: string[];
}
