"""One module per careers platform. Each has request(company, page) -> HttpRequest and
parse(body) -> ParsedPage. A new platform is a new module here and a line below."""

from types import ModuleType

from jobtracker.domain.models import SourceKind
from jobtracker.domain.sources import facetwp, greenhouse

SOURCES: dict[SourceKind, ModuleType] = {
    SourceKind.FACETWP: facetwp,
    SourceKind.GREENHOUSE: greenhouse,
}
