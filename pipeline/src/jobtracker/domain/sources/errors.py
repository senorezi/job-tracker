from etl.domain.run import PermanentError


class ParseError(PermanentError):
    """The response isn't what this source kind expects. Retrying the same bytes won't help."""
