#target photoshop

// =====================================================
// PHOTOSHOP ACTION PROCESSOR - CS6 COMPATIBLE
// (c) 2025 Sofyan Hadi - Cititex Jember
// dengan fitur SAVE PRESET
// =====================================================

app.bringToFront();

// File locations
var PRESET_FILE = new File(Folder.temp + "/ps_action_presets.txt");
var FOLDER_HISTORY_FILE = new File(Folder.temp + "/ps_folder_history.txt");

// ============ FOLDER HISTORY FUNCTIONS ============

function saveLastFolder(folderPath) {
    try {
        if (FOLDER_HISTORY_FILE.open("w")) {
            FOLDER_HISTORY_FILE.write(folderPath);
            FOLDER_HISTORY_FILE.close();
        }
    } catch (e) { }
}

function getLastFolder() {
    try {
        if (FOLDER_HISTORY_FILE.exists && FOLDER_HISTORY_FILE.open("r")) {
            var lastFolder = FOLDER_HISTORY_FILE.read();
            FOLDER_HISTORY_FILE.close();
            var folder = new Folder(lastFolder);
            if (folder.exists) return folder;
        }
    } catch (e) { }
    return null;
}

// ============ PRESET FUNCTIONS ============

function loadPresets() {
    var presets = [];
    try {
        if (PRESET_FILE.exists && PRESET_FILE.open("r")) {
            var content = PRESET_FILE.read();
            PRESET_FILE.close();
            var lines = content.split("\n");
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];
                if (line.indexOf("|") > -1) {
                    var parts = line.split("|");
                    if (parts.length >= 3) {
                        presets.push({
                            name: parts[0],
                            actionSet: parts[1],
                            actionName: parts[2]
                        });
                    }
                }
            }
        }
    } catch (e) { }
    return presets;
}

function savePresets(presets) {
    try {
        if (PRESET_FILE.open("w")) {
            for (var i = 0; i < presets.length; i++) {
                PRESET_FILE.writeln(presets[i].name + "|" + presets[i].actionSet + "|" + presets[i].actionName);
            }
            PRESET_FILE.close();
            return true;
        }
    } catch (e) { }
    return false;
}

function showPresetMenu(presets) {
    var menuText = "PRESET MENU\n\n";
    menuText += "0 = Manual Input\n";

    if (presets.length === 0) {
        menuText += "(Belum ada preset)\n";
    } else {
        for (var i = 0; i < presets.length; i++) {
            menuText += (i + 1) + " = " + presets[i].name + "\n";
        }
    }

    menuText += "\nS = Simpan Preset\n";
    menuText += "D = Hapus Preset\n\n";
    menuText += "Ketik pilihan:";

    return prompt(menuText, "0");
}

// ============ MAIN ============

var startProcess = confirm(
    "PHOTOSHOP ACTION PROCESSOR v2\n" +
    "(c) 2025 Sofyan Hadi - Cititex Jember\n\n" +
    "Fitur:\n" +
    "✓ Save & Load Preset\n" +
    "✓ Pilih file gambar\n" +
    "✓ Export ke TIFF\n\n" +
    "Klik OK untuk mulai."
);

if (startProcess) {
    mainMenu();
}

function mainMenu() {
    var presets = loadPresets();
    var choice = showPresetMenu(presets);

    if (!choice) {
        alert("Proses dibatalkan.");
        return;
    }

    choice = choice.toUpperCase();

    if (choice === "S") {
        // Save new preset
        saveNewPreset(presets);
        mainMenu(); // Return to menu
        return;
    }

    if (choice === "D") {
        // Delete preset
        deletePreset(presets);
        mainMenu(); // Return to menu
        return;
    }

    var choiceNum = parseInt(choice);

    if (isNaN(choiceNum)) {
        alert("Pilihan tidak valid.");
        mainMenu();
        return;
    }

    if (choiceNum === 0) {
        // Manual input
        runManualInput();
    } else if (choiceNum > 0 && choiceNum <= presets.length) {
        // Use preset
        var preset = presets[choiceNum - 1];
        runWithPreset(preset.actionSet, preset.actionName, preset.name);
    } else {
        alert("Pilihan tidak valid.");
        mainMenu();
    }
}

function saveNewPreset(presets) {
    var presetName = prompt("Masukkan NAMA PRESET:\n(contoh: Spotwhite Kain, Resize HD, dll)", "");
    if (!presetName) return;

    var actionSet = prompt("Masukkan nama ACTION SET:", "Default Actions");
    if (!actionSet) return;

    var actionName = prompt("Masukkan nama ACTION:", "");
    if (!actionName) return;

    presets.push({
        name: presetName,
        actionSet: actionSet,
        actionName: actionName
    });

    if (savePresets(presets)) {
        alert("✓ Preset \"" + presetName + "\" berhasil disimpan!");
    } else {
        alert("✗ Gagal menyimpan preset.");
    }
}

function deletePreset(presets) {
    if (presets.length === 0) {
        alert("Tidak ada preset untuk dihapus.");
        return;
    }

    var listText = "Pilih preset yang akan dihapus:\n\n";
    for (var i = 0; i < presets.length; i++) {
        listText += (i + 1) + ". " + presets[i].name + "\n";
    }
    listText += "\nMasukkan nomor:";

    var delChoice = prompt(listText, "");
    if (!delChoice) return;

    var delNum = parseInt(delChoice) - 1;
    if (isNaN(delNum) || delNum < 0 || delNum >= presets.length) {
        alert("Pilihan tidak valid.");
        return;
    }

    var deletedName = presets[delNum].name;
    presets.splice(delNum, 1);

    if (savePresets(presets)) {
        alert("✓ Preset \"" + deletedName + "\" berhasil dihapus!");
    }
}

function runManualInput() {
    var actionSet = prompt(
        "STEP 1: Masukkan nama ACTION SET\n\n" +
        "Lihat di panel Actions (Window > Actions)\n" +
        "Nama folder action set:",
        "Default Actions"
    );
    if (!actionSet) return;

    var actionName = prompt(
        "STEP 2: Masukkan nama ACTION\n\n" +
        "Action Set: " + actionSet + "\n\n" +
        "Nama action:",
        ""
    );
    if (!actionName) return;

    // Ask to save as preset
    var saveAsPreset = confirm(
        "Simpan sebagai preset untuk penggunaan berikutnya?\n\n" +
        "Action Set: " + actionSet + "\n" +
        "Action: " + actionName
    );

    if (saveAsPreset) {
        var presetName = prompt("Nama preset:", actionName);
        if (presetName) {
            var presets = loadPresets();
            presets.push({
                name: presetName,
                actionSet: actionSet,
                actionName: actionName
            });
            savePresets(presets);
            alert("✓ Preset disimpan!");
        }
    }

    selectFilesAndProcess(actionSet, actionName);
}

function runWithPreset(actionSet, actionName, presetName) {
    var confirmUse = confirm(
        "Menggunakan preset: " + presetName + "\n\n" +
        "Action Set: " + actionSet + "\n" +
        "Action: " + actionName + "\n\n" +
        "Lanjutkan?"
    );

    if (!confirmUse) {
        mainMenu();
        return;
    }

    selectFilesAndProcess(actionSet, actionName);
}

function selectFilesAndProcess(actionSet, actionName) {
    // Select files
    alert(
        "PILIH FILE GAMBAR\n\n" +
        "Klik OK, lalu pilih gambar yang mau diproses.\n" +
        "Gunakan Ctrl+Click untuk memilih banyak file."
    );

    var files = File.openDialog(
        "Pilih gambar untuk diproses",
        "Image Files:*.jpg;*.jpeg;*.png;*.tif;*.tiff;*.psd",
        true
    );

    if (!files || files.length === 0) {
        alert("Tidak ada file dipilih.");
        return;
    }

    if (!(files instanceof Array)) {
        files = [files];
    }

    // Confirm files
    var fileList = "";
    var maxShow = Math.min(files.length, 8);
    for (var i = 0; i < maxShow; i++) {
        fileList += "• " + files[i].name + "\n";
    }
    if (files.length > 8) {
        fileList += "... +" + (files.length - 8) + " file lainnya\n";
    }

    var confirmProcess = confirm(
        "KONFIRMASI PROSES\n\n" +
        "Action: " + actionSet + " > " + actionName + "\n" +
        "Jumlah: " + files.length + " file\n\n" +
        fileList + "\n" +
        "Lanjutkan?"
    );

    if (!confirmProcess) return;

    // Select output folder with history
    var lastFolder = getLastFolder();
    var folderMsg = "PILIH FOLDER OUTPUT\n\nKlik OK lalu pilih folder untuk menyimpan hasil TIFF.";
    if (lastFolder) {
        folderMsg += "\n\nFolder terakhir: " + lastFolder.fsName;
    }
    alert(folderMsg);

    var outputFolder = Folder.selectDialog("Pilih Folder Output", lastFolder);
    if (!outputFolder) return;

    if (!outputFolder.exists) {
        outputFolder.create();
    }

    // Save folder history
    saveLastFolder(outputFolder.fsName);

    // Process
    processFiles(files, outputFolder, actionSet, actionName);
}

function processFiles(files, outputFolder, actionSet, actionName) {
    var successCount = 0;
    var failCount = 0;
    var failedFiles = [];

    var oldDisplayDialogs = app.displayDialogs;
    app.displayDialogs = DialogModes.NO;

    for (var i = 0; i < files.length; i++) {
        var file = files[i];
        var doc = null;

        try {
            doc = app.open(file);

            try {
                app.doAction(actionName, actionSet);
                var baseName = doc.name.replace(/\.[^\.]+$/, "");
                var saveFile = new File(outputFolder.fsName + "/" + baseName + ".tif");
                saveDocumentAsTiff(doc, saveFile);
                successCount++;
            } catch (actionErr) {
                failCount++;
                failedFiles.push(file.name);
            }

            doc.close(SaveOptions.DONOTSAVECHANGES);

        } catch (e) {
            failCount++;
            failedFiles.push(file.name);
            if (doc) {
                try { doc.close(SaveOptions.DONOTSAVECHANGES); } catch (x) { }
            }
        }
    }

    app.displayDialogs = oldDisplayDialogs;

    // Result
    var resultMsg = "===== SELESAI =====\n\n" +
        "✓ Berhasil: " + successCount + " file\n" +
        "✗ Gagal: " + failCount + " file\n\n" +
        "Output: " + outputFolder.fsName;

    if (failedFiles.length > 0 && failedFiles.length <= 5) {
        resultMsg += "\n\nFile gagal:\n";
        for (var j = 0; j < failedFiles.length; j++) {
            resultMsg += "• " + failedFiles[j] + "\n";
        }
    }

    alert(resultMsg);
}

function saveDocumentAsTiff(doc, saveFile) {
    var tiffOptions = new TiffSaveOptions();
    tiffOptions.embedColorProfile = true;
    tiffOptions.imageCompression = TIFFEncoding.NONE;
    doc.saveAs(saveFile, tiffOptions, true, Extension.LOWERCASE);
}
