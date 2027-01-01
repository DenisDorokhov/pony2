package net.dorokhov.pony2.web.dto;

import java.util.List;

public record ImageIdsDto(List<String> artworkIds, List<String> externalImageIds) {
}
