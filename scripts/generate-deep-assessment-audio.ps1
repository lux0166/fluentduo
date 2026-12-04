param(
  [string]$OutDir = "apps/web/public/audio/deep"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# Export exact transcripts directly from bank/deep-listening-bank.ts so audio never drifts from bank scripts.
$json = node --import tsx -e "import { DEEP_LISTENING_GROUPS } from './apps/api/src/modules/first-conversation/bank/deep-listening-bank.ts'; console.log(JSON.stringify(DEEP_LISTENING_GROUPS));"
$groups = $json | ConvertFrom-Json

function Normalize-SpeechText {
  param([string]$Text)
  $t = $Text
  $t = $t -replace ([string][char]0x2019), "'"
  $t = $t -replace ([string][char]0x2018), "'"
  $t = $t -replace ([string][char]0x201C), '"'
  $t = $t -replace ([string][char]0x201D), '"'
  $t = $t -replace ([string][char]0x2014), ', '
  $t = $t -replace ([string][char]0x2013), ' to '
  return $t
}

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
$maleVoice = ($voices | Where-Object { $_ -like "*David*" } | Select-Object -First 1)
$femaleVoice = ($voices | Where-Object { $_ -like "*Zira*" } | Select-Object -First 1)
if (-not $maleVoice) { $maleVoice = $voices[0] }
if (-not $femaleVoice) { $femaleVoice = $maleVoice }

$audioFormat = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
  11025,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
  [System.Speech.AudioFormat.AudioChannel]::Mono
)

function Add-SpokenLine {
  param(
    [System.Speech.Synthesis.PromptBuilder]$Builder,
    [string]$VoiceName,
    [string]$Text,
    [int]$PauseMs = 600
  )
  $Builder.StartVoice($VoiceName)
  $Builder.AppendText((Normalize-SpeechText -Text $Text))
  $Builder.EndVoice()
  if ($PauseMs -gt 0) {
    $Builder.AppendBreak([TimeSpan]::FromMilliseconds($PauseMs))
  }
}

$index = 0
foreach ($group in $groups) {
  $index++
  $fileName = [System.IO.Path]::GetFileName($group.audioPath)
  $outPath = Join-Path $OutDir $fileName
  $lines = ($group.transcriptEn -split "`n") | Where-Object { $_.Trim().Length -gt 0 }

  $pb = New-Object System.Speech.Synthesis.PromptBuilder
  $synth.Rate = -1

  if ($group.part -eq 1) {
    $narrator = if ($index % 2 -eq 0) { $femaleVoice } else { $maleVoice }
    Add-SpokenLine -Builder $pb -VoiceName $narrator -Text "Look at the picture." -PauseMs 700
    foreach ($line in $lines) {
      $clean = $line -replace '^\(([A-D])\)\s*', '$1. '
      Add-SpokenLine -Builder $pb -VoiceName $narrator -Text $clean -PauseMs 900
    }
  }
  elseif ($group.part -eq 2) {
    $asker = if ($index % 2 -eq 0) { $femaleVoice } else { $maleVoice }
    $responder = if ($asker -eq $maleVoice) { $femaleVoice } else { $maleVoice }
    foreach ($line in $lines) {
      if ($line -match '^Q:\s*(.+)$') {
        Add-SpokenLine -Builder $pb -VoiceName $asker -Text $Matches[1] -PauseMs 950
      } else {
        $clean = $line -replace '^\(([A-C])\)\s*', '$1. '
        Add-SpokenLine -Builder $pb -VoiceName $responder -Text $clean -PauseMs 750
      }
    }
  }
  elseif ($group.part -eq 3) {
    foreach ($line in $lines) {
      if ($line -match '^Man:\s*(.+)$') {
        Add-SpokenLine -Builder $pb -VoiceName $maleVoice -Text $Matches[1] -PauseMs 450
      } elseif ($line -match '^Woman:\s*(.+)$') {
        Add-SpokenLine -Builder $pb -VoiceName $femaleVoice -Text $Matches[1] -PauseMs 450
      } else {
        Add-SpokenLine -Builder $pb -VoiceName $maleVoice -Text $line -PauseMs 450
      }
    }
  }
  else {
    $speaker = if ($index % 2 -eq 0) { $femaleVoice } else { $maleVoice }
    foreach ($line in $lines) {
      Add-SpokenLine -Builder $pb -VoiceName $speaker -Text $line -PauseMs 500
    }
  }

  $synth.SetOutputToWaveFile($outPath, $audioFormat)
  $synth.Speak($pb)
  $synth.SetOutputToNull()
}

$synth.Dispose()
Write-Output ("Generated {0} WAV files in {1}" -f $groups.Count, $OutDir)
