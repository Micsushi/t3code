import type { EnvironmentReadAloudSystemSpeechRequest } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { windowsPowerShellPath } from "@t3tools/shared/windowsSystem";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const speechProgram = Buffer.from(
  `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$wave = New-Object System.IO.MemoryStream
try {
  $available = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled })
  if ($available.Length -eq 0) { return }
  $selected = $available | Where-Object { $_.VoiceInfo.Name -ceq $request.voice } | Select-Object -First 1
  if ($selected) { $synth.SelectVoice($selected.VoiceInfo.Name) }
  $synth.Rate = [int]$request.rate
  $synth.SetOutputToWaveStream($wave)
  $synth.Speak([string]$request.text)
  $synth.SetOutputToNull()
  if ($wave.Length -le 3MB) { [Console]::Write([Convert]::ToBase64String($wave.ToArray())) }
} finally {
  $synth.Dispose()
  $wave.Dispose()
}
`,
  "utf16le",
).toString("base64");

const encodeSpeechRequest = Schema.encodeEffect(
  Schema.fromJsonString(
    Schema.Struct({ text: Schema.String, voice: Schema.NullOr(Schema.String), rate: Schema.Int }),
  ),
);

export const synthesizeWindowsSpeech = Effect.fn("WindowsSpeech.synthesize")(function* (
  input: EnvironmentReadAloudSystemSpeechRequest,
) {
  if ((yield* HostProcess.Platform) !== "win32" || !input.text.trim()) return null;

  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const env = yield* HostProcess.Environment;
  const request = yield* encodeSpeechRequest({
    text: input.text,
    voice: input.voice,
    rate: Math.round((input.speed - 1) * 5),
  }).pipe(Effect.option);
  if (Option.isNone(request)) return null;
  const command = ChildProcess.make(
    windowsPowerShellPath(env),
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", speechProgram],
    {
      stdin: Stream.encodeText(Stream.make(request.value)),
      stderr: "ignore",
      shell: false,
      windowsHide: true,
      forceKillAfter: "1 second",
    },
  );
  const output = yield* spawner.string(command).pipe(
    Effect.timeoutOption("30 seconds"),
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  const audioBase64 = Option.getOrUndefined(output);
  return audioBase64?.startsWith("UklGR") ? { audioBase64 } : null;
});
