package com.cnu.lsrs.controller;

import com.cnu.lsrs.domain.CancelReason;
import com.cnu.lsrs.domain.Role;
import com.cnu.lsrs.service.AdminService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Validated
@RestController
@RequestMapping("/api/admin")
public class AdminController {

	private final AdminService adminService;

	public AdminController(AdminService adminService) {
		this.adminService = adminService;
	}

	@GetMapping("/seats")
	public AdminService.DashboardResponse seats() {
		return adminService.getDashboard();
	}

	@GetMapping("/users")
	public List<AdminService.UserHistory> users(@RequestParam(required = false) String studentNo) {
		return adminService.findUsers(studentNo);
	}

	@GetMapping("/statistics")
	public AdminService.StatisticsResponse statistics(@RequestParam LocalDateTime startAt,
													  @RequestParam LocalDateTime endAt) {
		return adminService.getStatistics(startAt, endAt);
	}

	@PatchMapping("/{userId}/restriction")
	public AdminService.RestrictionResponse updateRestriction(@PathVariable Long userId,
															  @Valid @RequestBody RestrictionRequest request) {
		return adminService.updateRestriction(userId, request.restricted(), request.restrictionUntil());
	}

	@PatchMapping("/{userId}/no-show-count")
	public AdminService.RestrictionResponse resetNoShowCount(@PathVariable Long userId) {
		return adminService.resetNoShowCount(userId);
	}

	@PatchMapping("/{userId}/role")
	public AdminService.UserRoleResponse updateUserRole(@PathVariable Long userId,
														@Valid @RequestBody RoleRequest request) {
		return adminService.updateUserRole(userId, request.role());
	}

	@PostMapping("/reservations/{reservationId}/cancel")
	@ResponseStatus(HttpStatus.OK)
	public AdminService.CancellationResponse forceCancel(@PathVariable Long reservationId,
														 @Valid @RequestBody CancellationRequest request) {
		return adminService.forceCancel(reservationId, request.reason(), request.applyNoShowPenalty());
	}

	@GetMapping("/policies")
	public AdminService.PolicySettings policies() {
		return adminService.getPolicies();
	}

	@PutMapping("/policies")
	public AdminService.PolicyValue updateExamPolicy(@Valid @RequestBody PolicyRequest request) {
		return adminService.saveExamPolicy(request.startDate(), request.endDate());
	}

	@DeleteMapping("/policies/exam")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void clearExamPolicies() {
		adminService.clearExamPolicies();
	}

	public record RestrictionRequest(@NotNull Boolean restricted, LocalDateTime restrictionUntil) {
	}

	public record RoleRequest(@NotNull Role role) {
	}

	public record CancellationRequest(@NotNull CancelReason reason, @NotNull Boolean applyNoShowPenalty) {
	}

	public record PolicyRequest(
			@NotNull LocalDate startDate,
			@NotNull LocalDate endDate) {
	}

	@GetMapping("/statistics/excel")
	public ResponseEntity<byte[]> downloadStatisticsExcel(@RequestParam LocalDateTime startAt,
											  @RequestParam LocalDateTime endAt) throws IOException {
		AdminService.StatisticsResponse statistics = adminService.getStatistics(startAt, endAt);

		try (XSSFWorkbook workbook = new XSSFWorkbook();
			 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
			Sheet sheet = workbook.createSheet("30분 이용 통계");
			Row header = sheet.createRow(0);
			header.createCell(0).setCellValue("시간대");
			header.createCell(1).setCellValue("사용 인원");
			header.createCell(2).setCellValue("가동률(%)");
			header.createCell(3).setCellValue("구간 예약수");
			header.createCell(4).setCellValue("누적 예약수");

			for (int i = 0; i < statistics.points().size(); i++) {
				AdminService.StatisticsPoint point = statistics.points().get(i);
				Row row = sheet.createRow(i + 1);
				row.createCell(0).setCellValue(point.bucketStart().toString());
				row.createCell(1).setCellValue(point.userCount());
				row.createCell(2).setCellValue(point.utilizationRate().doubleValue());
				row.createCell(3).setCellValue(point.reservationCount());
				row.createCell(4).setCellValue(point.cumulativeReservationCount());
			}
			for (int column = 0; column <= 4; column++) {
				sheet.autoSizeColumn(column);
			}
			workbook.write(output);

			byte[] content = output.toByteArray();
			HttpHeaders headers = new HttpHeaders();
			headers.setContentType(MediaType.parseMediaType(
					"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
			headers.setContentDispositionFormData("attachment", "statistics-30min.xlsx");
			headers.setContentLength(content.length);
			return ResponseEntity.ok().headers(headers).body(content);
		}
	}
}
