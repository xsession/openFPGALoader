rem Bit file upload
@echo off
SET CABLE=digilent_hs3
SET FPGA_CHIP=xc7a35t
SET BIT_FILE=dcb1670_top.bit
SET MCS_FILE=dcb1670_top.mcs

echo ⌛ Feltöltés az FPGA SRAM memóriájába...
openFPGALoader -c %CABLE% --fpga %FPGA_CHIP% %BIT_FILE%

rem Ha a Flash memóriába szeretnéd írni (permanens), használd ezt helyette:
rem openFPGALoader -c %CABLE% --fpga %FPGA_CHIP% -f %BIT_FILE%

if %errorlevel% equ 0 (
    echo ✅ Sikeres feltöltés!
) else (
    echo ❌ Hiba történt.
    pause
)

# .mcs fájl végleges beírása a Flash-be:
openFPGALoader -c digilent_hs3 --fpga xc7a35t -f --file-type mcs MCS_FILE

rem fpga_type: MT25QL256ABA1EW9-0SIT -> n25q256a
rem openFPGALoader -c digilent_hs3 --fpga xc7a35t -f --external-flash w25q128jv fw.bit


rem FPGA detect
rem openFPGALoader -c digilent_hs3 --detect


rem bit file upload script
.\openFPGALoader.exe -c digilent_hs3 ../../../../test_fw/dcb1670_top.bit

rem flash upload
.\openFPGALoader.exe -c digilent_hs3 --external-flash n25q256a ../../../../test_fw/dcb1670_top.mcs --fpga-part xc7a35tfgg484 -f spiOverJtag_xc7a35tfgg484.bit


.\openFPGALoader.exe `                                               
>>   -c digilent_hs3 `
>>   --fpga-part xc7a35tfgg484 `
>>   --external-flash `
>>   -f `                       
>>   ..\..\..\..\test_fw\dcb1670_top.mcs

.\openFPGALoader.exe --scan-usb

.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --detect   

.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --freq 700000 --detect

.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --external-flash -f ..\..\..\..\test_fw\5042-9033\FW-5042-9033-T30.mcs       
.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --external-flash -f ..\..\..\..\test_fw\5042-9033\FW-5042-9033-T30.mcs --bridge ..\..\..\..\test_fw\5042-9033\pab0_top.bit 

rem Do not pass pab0_top.bit as --bridge: it is an application image, not SPI-over-JTAG.
rem --fpga-part selects the packaged spiOverJtag_xc6slx45tfgg484.bit.gz bridge.
.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --external-flash -f ..\..\..\..\test_fw\5042-9033\FW-5042-9033-T30.mcs


.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --external-flash -f ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\example\fw_files\application\EL-24-80\FW-24-80-R410.MCS --bridge ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\S320_06_20260703.bit

.\openFPGALoader.exe -c xilinxPlatformCableUsb -f ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\example\fw_files\application\EL-24-80\FW-24-80-R410.MCS --bridge ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\S320_06_20260703.bit


.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --enable-quad -f ..\..\..\..\test_fw\5042-9033\FW-5042-9033-T30.mcs  

.\openFPGALoader.exe -c xilinxPlatformCableUsb --fpga-part xc7a35tfgg484 --external-flash -f ..\..\..\..\test_fw\dcb1670_top.mcs --index-chain 0

.\openFPGALoader.exe -c xilinxPlatformCableUsb --fpga-part xc7a35tfgg484 --detect-external-flash --index-chain 0  

.\openFPGALoader.exe --list-flash

.\openFPGALoader.exe -c digilent_hs3 --fpga-part -c xilinxPlatformCableUsb_alt --fpga-part xc7a35tfgg484 --detect-external-flash -v -v --detect-external-flash -v -v

.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc7a35tfgg484 --detect-external-flash -v -v

.\openFPGALoader.exe -c xilinxPlatformCableUsb_alt --fpga-part xc6slx45tfgg484 --external-flash --dump-flash --file-size 16777216 -o 0 flash_dump.bin -v

.\openFPGALoader.exe -c xilinxPlatformCableUsb --fpga-part xc6slx9tqg144 --external-flash -f ..\..\..\..\test_fw\EL-24-02\mcc_servo_fpga_fw-0v3-2024_0620_0922.mcs  

@rem This worked previosly missed flash controller needed M25P40
.\openFPGALoader.exe -c digilent_hs3 --fpga-part xc6slx9tqg144 --external-flash -f ..\..\..\..\test_fw\EL-24-02\mcc_servo_fpga_fw-0v3-2024_0620_0922.mcs    

@rem Here the bit file not nessesary because the jed file contain what need for programming
.\openFPGALoader.exe -c ft2232 -f ../../../../test_fw\EL-26-38-00_spin_scan\el_27_37_00_el_27_37_00_3V0.jed -v --index-chain 0 --verify

.\openFPGALoader.exe -c digilent_hs3 --detect -v --freq 100000 --misc-device 05059093,8,xilinx_unknown

@rem 
.\openFPGALoader.exe -c digilent_hs3 --freq 6000000 --misc-device 05059093,8,xilinx_unknown --index-chain 2 -f ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\example\fw_files\application\EL-24-80\FW-24-80-R410.MCS --bridge ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\S320_06_20260703.bit

.\openFPGALoader.exe -c digilent_hs3 --freq 1000000 --index-chain 0 -f path\to\your_prom0.mcs -v

.\openFPGALoader.exe -c digilent_hs3 --index-chain 1 -f -f ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\example\fw_files\application\EL-24-80\FW-24-80-R410.MCS -v

.\openFPGALoader.exe -c digilent_hs3 --index-chain 1 --dump-flash flash_dump_chain_index_1_1.mcs -v

.\openFPGALoader.exe -c digilent_hs3 --index-chain 1 -f flash_dump_chain_index_1_1.mcs -v

.\openFPGALoader.exe -c digilent_hs3 -v --bridge ..\..\..\..\test_fw\_IMPACT_BATCH_DCS_FW\_IMPACT_BATCH\S320_06_20260703.bit --index-chain 0 --external-flash -f flash_dump_chain_index_0_dcs7_hex_.mcs

./openFPGALoader.exe -c digilent_hs3 -v --fpga-part xc7a200tffg1156 --index-chain 0 --external-flash --dump-flash flash_dump_chain_index_0_dcs7_hex__.mcs 

.\openFPGALoader.exe -c usb-blaster --detect -v  

docker compose -f docker-compose.cross-windows.yml run --rm windows-cross    

act -j windows-cross -P ubuntu-24.04=ghcr.io/catthehacker/ubuntu:act-latest --container-architecture linux/amd64 -vv

./openFPGALoader.exe -c digilent_hs3 -v --fpga-part xc7a200tfbg676 --index-chain 0 -f ./firmware_file.mcs 


rem ============================================================
rem  Xilinx Platform Cable USB - DLC9LP (Spartan-6 xc6slx9tqg144)
rem ------------------------------------------------------------
rem  The DLC9LP factory FX2 firmware leaves the cable CPLD
rem  unconfigured (CPLD version 0000) -> accelerated engine
rem  cannot prime and EP0 stalls until power cycle.
rem  Fix: xpcu-dlc9lp.bat auto-loads xusb_xlp.hex (FX2 RAM)
rem  which initializes the CPLD. One-time per power cycle.
rem ============================================================

rem Preferred: helper script sets all env vars for you
xpcu-dlc9lp.bat --fpga-part xc6slx9tqg144 --external-flash --dump-flash flash_dump.mcs

rem Equivalent manual PowerShell (if you don't use the .bat):
rem   $env:OPENFPGALOADER_XPCU_ACCELERATED=1
rem   $env:OPENFPGALOADER_DATA_DIR="E:\GIT\openFPGALoader\deploy\ise_programmer_bins"
rem   $env:OPENFPGALOADER_SOJ_DIR="E:\GIT\openFPGALoader\src\transport_db\spiOverJtag"
rem   .\out\build\windows-release-static-full\openFPGALoader.exe -c xilinxPlatformCableUsb --fpga-part xc6slx9tqg144 --external-flash --dump-flash flash_dump.mcs
rem
rem Flash write example:
rem   xpcu-dlc9lp.bat --fpga-part xc6slx9tqg144 --external-flash -f ..\..\..\..\test_fw\EL-24-02\mcc_servo_fpga_fw-0v3-2024_0620_0922.mcs
rem
rem Quick cable/FPGAs check:
rem   xpcu-dlc9lp.bat --detect -v