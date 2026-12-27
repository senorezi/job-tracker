/** What was asked for doesn't exist. The API answers 404 with its message, which is written for a reader. */
export class NotFoundError extends Error {}

/** What was sent can't be done as it is. The API answers 400 with its message, which is written for a reader. */
export class InvalidInputError extends Error {}
