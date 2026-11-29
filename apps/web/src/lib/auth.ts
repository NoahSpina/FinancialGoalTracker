import {
  AuthenticationDetails,
  CognitoUser,
  CognitoUserPool,
  CognitoUserSession,
} from "amazon-cognito-identity-js";

import { cognitoConfig, isMockMode } from "./env";

const MOCK_TOKEN = "mock-jwt-token";
const STORAGE_KEY = "goal-tracker-cognito-user";

export type SignInResult =
  | { status: "signedIn" }
  | { status: "newPasswordRequired" };

let pendingUser: CognitoUser | null = null;
let mockSignedIn = false;

function userPool(): CognitoUserPool {
  const { userPoolId, clientId } = cognitoConfig();
  return new CognitoUserPool({
    UserPoolId: userPoolId,
    ClientId: clientId,
  });
}

function persistUsername(username: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(STORAGE_KEY, username);
}

function clearPersistedUsername(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(STORAGE_KEY);
}

function cognitoUser(email: string): CognitoUser {
  return new CognitoUser({
    Username: email,
    Pool: userPool(),
  });
}

function currentCognitoUser(): CognitoUser | null {
  if (isMockMode()) {
    return mockSignedIn ? cognitoUser("mock@local") : null;
  }
  const pool = userPool();
  return pool.getCurrentUser();
}

function sessionToPromise(user: CognitoUser): Promise<CognitoUserSession> {
  return new Promise((resolve, reject) => {
    user.getSession((error: Error | null, session: CognitoUserSession | null) => {
      if (error !== null) {
        reject(error);
        return;
      }
      if (session === null || !session.isValid()) {
        reject(new Error("Invalid session"));
        return;
      }
      resolve(session);
    });
  });
}

export async function getCurrentSession(): Promise<CognitoUserSession | null> {
  if (isMockMode()) {
    return null;
  }
  const user = currentCognitoUser();
  if (user === null) {
    return null;
  }
  try {
    return await sessionToPromise(user);
  } catch {
    return null;
  }
}

export async function getIdToken(): Promise<string | null> {
  if (isMockMode()) {
    return mockSignedIn ? MOCK_TOKEN : null;
  }
  const session = await getCurrentSession();
  if (session === null) {
    return null;
  }
  return session.getIdToken().getJwtToken();
}

export function signIn(email: string, password: string): Promise<SignInResult> {
  if (isMockMode()) {
    mockSignedIn = true;
    return Promise.resolve({ status: "signedIn" });
  }

  const user = cognitoUser(email.trim());
  const authDetails = new AuthenticationDetails({
    Username: email.trim(),
    Password: password,
  });

  return new Promise((resolve, reject) => {
    user.authenticateUser(authDetails, {
      onSuccess: () => {
        pendingUser = null;
        persistUsername(email.trim());
        resolve({ status: "signedIn" });
      },
      onFailure: (err) => {
        reject(err);
      },
      newPasswordRequired: () => {
        pendingUser = user;
        resolve({ status: "newPasswordRequired" });
      },
    });
  });
}

export function completeNewPassword(password: string): Promise<void> {
  if (isMockMode()) {
    mockSignedIn = true;
    return Promise.resolve();
  }
  const user = pendingUser;
  if (user === null) {
    return Promise.reject(new Error("No pending password challenge"));
  }

  return new Promise((resolve, reject) => {
    user.completeNewPasswordChallenge(
      password,
      {},
      {
        onSuccess: () => {
          pendingUser = null;
          const username = user.getUsername();
          persistUsername(username);
          resolve();
        },
        onFailure: (err) => {
          reject(err);
        },
      },
    );
  });
}

export function signOut(): void {
  mockSignedIn = false;
  pendingUser = null;
  clearPersistedUsername();
  if (isMockMode()) {
    return;
  }
  const user = userPool().getCurrentUser();
  if (user !== null) {
    user.signOut();
  }
}

export function isAuthenticatedMock(): boolean {
  return isMockMode() && mockSignedIn;
}