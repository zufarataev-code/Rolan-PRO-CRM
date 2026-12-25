"use client";

import { FormEvent, useState } from "react";

import styles from "./auth-card.module.css";
import { AuthPasswordField } from "./auth-password-field";
import { destinationForRoles } from "@/lib/auth/destination";

type LoginResponse = {
  data?: {
    user?: {
      must_change_password?: boolean;
      roles?: string[];
      activeRole?: string;
    };
  };
  errors?: Array<{ message?: string }>;
};

/** Opens the phone install steps from public/pwa-install.js (loaded by the root layout). */
function openInstallSteps() {
  (window as Window & { RolanProInstall?: { open: () => void } }).RolanProInstall?.open();
}

function loginErrorMessage(status: number, serverMessage?: string) {
  if (status === 401) {
    return "Неверный email или пароль. Если пароль меняли на другом устройстве, введите новый и проверьте, не подставил ли браузер старый сохранённый пароль.";
  }
  if (status === 403) {
    return "У этого сотрудника нет активной роли. Обратитесь к владельцу.";
  }
  return serverMessage || "Не удалось войти.";
}

export function AuthLoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json()) as LoginResponse;

      if (!response.ok) {
        setError(loginErrorMessage(response.status, payload.errors?.[0]?.message));
        return;
      }

      const next = new URLSearchParams(window.location.search).get("next") || "";
      const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "";
      window.location.assign(
        payload.data?.user?.must_change_password
          ? "/change-password"
          : safeNext || destinationForRoles(payload.data?.user?.activeRole ? [payload.data.user.activeRole] : payload.data?.user?.roles ?? []),
      );
    } catch {
      setError("Сервер недоступен. Попробуйте ещё раз.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.shell}>
      <section className={styles.card}>
        <h1 className={styles.brand}>ROLANPRO CRM</h1>
        <p className={styles.subtitle}>Единый вход для команды</p>
        <form className={styles.form} onSubmit={submit}>
          <label className={styles.label}>
            Email
            <input
              className={styles.input}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className={styles.label}>
            Пароль
            <AuthPasswordField
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <div className={styles.formLinkRow}>
            <a className={styles.link} href="/forgot-password">Забыли пароль?</a>
          </div>
          {error ? <p className={styles.error}>{error}</p> : null}
          <button className={styles.button} disabled={pending} type="submit">
            {pending ? "Входим…" : "Войти"}
          </button>
        </form>
        <p className={styles.hint}>CRM работает с сервера. Скачивать HTML-файл на телефон для входа не нужно.</p>
        <button type="button" className={styles.installLink} onClick={openInstallSteps}>
          Установить CRM на телефон
        </button>
      </section>
    </main>
  );
}
