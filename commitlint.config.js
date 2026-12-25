// Copyright (c) 2026 Xerobi Labs (https://xerobi.com)
// SPDX-License-Identifier: MIT
// Author: Anis Afifi

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 100],
    'subject-empty': [2, 'never'],
    'type-empty': [2, 'never'],
  },
}
