export const ExitCode = {
  Ok: 0,
  NewCritical: 1,
  ConfigError: 2,
  LoginFailed: 3,
  Aborted: 4,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];
