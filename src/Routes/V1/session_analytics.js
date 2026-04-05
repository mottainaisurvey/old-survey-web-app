import express from 'express';
import { Parser } from 'json2csv';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import EnumerationSession from '../../Models/EnumerationSession.js';
import Building from '../../Models/Building.js';
// User model not needed - user data comes from populated userId field
import { authenticatePropertyEnumeration } from '../../Middlewares/propertyEnumerationAuth.js';

const router = express.Router();

/**
 * GET /sessions/analytics/advanced
 * Advanced session analytics with time-series data
 * 
 * Query parameters:
 * - startDate: ISO date string (default: 30 days ago)
 * - endDate: ISO date string (default: now)
 * - groupBy: 'day' | 'week' | 'month' (default: 'day')
 * - lotCode: string (optional)
 * - userId: string (optional, admin only)
 */
router.get('/', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      groupBy = 'day',
      lotCode,
      userId
    } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Date range
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    query.startTime = {
      $gte: startDate ? new Date(startDate) : thirtyDaysAgo,
      $lte: endDate ? new Date(endDate) : now
    };
    
    // Filters
    if (lotCode) query.lotCode = lotCode;
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .sort({ startTime: 1 })
      .lean();
    
    // Time-series aggregation
    const timeSeries = aggregateTimeSeries(sessions, groupBy);
    
    // Lot breakdown
    const lotBreakdown = aggregateByLot(sessions);
    
    // Supervisor performance
    const supervisorPerformance = aggregateBySupervisor(sessions);
    
    // Overall metrics
    const overall = calculateOverallMetrics(sessions);
    
    res.json({
      success: true,
      data: {
        timeSeries,
        lotBreakdown,
        supervisorPerformance,
        overall,
        filters: {
          startDate: query.startTime.$gte,
          endDate: query.startTime.$lte,
          groupBy,
          lotCode,
          userId
        }
      }
    });
    
  } catch (error) {
    console.error('[AdvancedAnalytics] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve advanced analytics',
      details: error.message
    });
  }
});

/**
 * GET /sessions/analytics/supervisor-performance
 * Detailed supervisor performance metrics
 */
router.get('/supervisor-performance', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { startDate, endDate, lotCode } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Date range
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) query.startTime.$gte = new Date(startDate);
      if (endDate) query.startTime.$lte = new Date(endDate);
    }
    
    if (lotCode) query.lotCode = lotCode;
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .lean();
    
    // Group by supervisor
    const supervisorMap = {};
    
    sessions.forEach(session => {
      const userId = session.userId._id.toString();
      
      if (!supervisorMap[userId]) {
        supervisorMap[userId] = {
          userId,
          name: session.userId.fullName || session.userId.name,
          email: session.userId.email,
          totalSessions: 0,
          activeSessions: 0,
          completedSessions: 0,
          totalBuildings: 0,
          totalDurationMinutes: 0,
          averageSessionDuration: 0,
          averageBuildingsPerSession: 0,
          lotsWorked: new Set(),
          firstSession: session.startTime,
          lastSession: session.startTime
        };
      }
      
      const supervisor = supervisorMap[userId];
      supervisor.totalSessions++;
      supervisor.totalBuildings += session.buildingsEnumerated || 0;
      supervisor.totalDurationMinutes += session.durationMinutes || 0;
      supervisor.lotsWorked.add(session.lotCode);
      
      if (session.isActive) {
        supervisor.activeSessions++;
      } else {
        supervisor.completedSessions++;
      }
      
      if (session.startTime < supervisor.firstSession) {
        supervisor.firstSession = session.startTime;
      }
      if (session.startTime > supervisor.lastSession) {
        supervisor.lastSession = session.startTime;
      }
    });
    
    // Calculate averages and convert Set to array
    const supervisors = Object.values(supervisorMap).map(sup => {
      const completedCount = sup.completedSessions;
      return {
        ...sup,
        lotsWorked: Array.from(sup.lotsWorked),
        lotCount: sup.lotsWorked.size,
        averageSessionDuration: completedCount > 0 
          ? Math.round(sup.totalDurationMinutes / completedCount) 
          : 0,
        averageBuildingsPerSession: completedCount > 0 
          ? Math.round(sup.totalBuildings / completedCount) 
          : 0,
        productivityScore: calculateProductivityScore(sup)
      };
    });
    
    // Sort by productivity score
    supervisors.sort((a, b) => b.productivityScore - a.productivityScore);
    
    res.json({
      success: true,
      data: {
        supervisors,
        summary: {
          totalSupervisors: supervisors.length,
          totalSessions: supervisors.reduce((sum, s) => sum + s.totalSessions, 0),
          totalBuildings: supervisors.reduce((sum, s) => sum + s.totalBuildings, 0)
        }
      }
    });
    
  } catch (error) {
    console.error('[SupervisorPerformance] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve supervisor performance',
      details: error.message
    });
  }
});

/**
 * GET /sessions/analytics/export
 * Export analytics data in various formats
 * 
 * Query parameters:
 * - format: 'csv' | 'excel' | 'pdf' (default: 'csv')
 * - startDate, endDate, lotCode, userId (same as advanced analytics)
 */
router.get('/export', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const {
      format = 'csv',
      startDate,
      endDate,
      lotCode,
      userId
    } = req.query;
    
    // Build query (same as advanced analytics)
    const query = {
      companyId: req.companyId
    };
    
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    
    query.startTime = {
      $gte: startDate ? new Date(startDate) : thirtyDaysAgo,
      $lte: endDate ? new Date(endDate) : now
    };
    
    if (lotCode) query.lotCode = lotCode;
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    // Get sessions
    const sessions = await EnumerationSession.find(query)
      .populate('userId', 'name email fullName')
      .sort({ startTime: -1 })
      .lean();
    
    // Export based on format
    switch (format.toLowerCase()) {
      case 'csv':
        await exportCSV(sessions, res);
        break;
      case 'excel':
        await exportExcel(sessions, res);
        break;
      case 'pdf':
        await exportPDF(sessions, res);
        break;
      default:
        res.status(400).json({
          success: false,
          error: 'Invalid format. Use csv, excel, or pdf'
        });
    }
    
  } catch (error) {
    console.error('[Export] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to export data',
      details: error.message
    });
  }
});

// ========== Helper Functions ==========

function aggregateTimeSeries(sessions, groupBy) {
  const timeSeriesMap = {};
  
  sessions.forEach(session => {
    const key = getTimeKey(session.startTime, groupBy);
    
    if (!timeSeriesMap[key]) {
      timeSeriesMap[key] = {
        period: key,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0,
        activeSessions: 0,
        completedSessions: 0
      };
    }
    
    timeSeriesMap[key].sessions++;
    timeSeriesMap[key].buildings += session.buildingsEnumerated || 0;
    timeSeriesMap[key].durationMinutes += session.durationMinutes || 0;
    
    if (session.isActive) {
      timeSeriesMap[key].activeSessions++;
    } else {
      timeSeriesMap[key].completedSessions++;
    }
  });
  
  return Object.values(timeSeriesMap).sort((a, b) => 
    new Date(a.period) - new Date(b.period)
  );
}

function aggregateByLot(sessions) {
  const lotMap = {};
  
  sessions.forEach(session => {
    if (!lotMap[session.lotCode]) {
      lotMap[session.lotCode] = {
        lotCode: session.lotCode,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0,
        supervisors: new Set()
      };
    }
    
    lotMap[session.lotCode].sessions++;
    lotMap[session.lotCode].buildings += session.buildingsEnumerated || 0;
    lotMap[session.lotCode].durationMinutes += session.durationMinutes || 0;
    lotMap[session.lotCode].supervisors.add(session.userId._id.toString());
  });
  
  return Object.values(lotMap).map(lot => ({
    ...lot,
    supervisorCount: lot.supervisors.size,
    supervisors: undefined
  }));
}

function aggregateBySupervisor(sessions) {
  const supervisorMap = {};
  
  sessions.forEach(session => {
    const userId = session.userId._id.toString();
    
    if (!supervisorMap[userId]) {
      supervisorMap[userId] = {
        userId,
        name: session.userId.fullName || session.userId.name,
        sessions: 0,
        buildings: 0,
        durationMinutes: 0
      };
    }
    
    supervisorMap[userId].sessions++;
    supervisorMap[userId].buildings += session.buildingsEnumerated || 0;
    supervisorMap[userId].durationMinutes += session.durationMinutes || 0;
  });
  
  return Object.values(supervisorMap).sort((a, b) => b.buildings - a.buildings);
}

function calculateOverallMetrics(sessions) {
  const total = sessions.length;
  const active = sessions.filter(s => s.isActive).length;
  const completed = sessions.filter(s => !s.isActive).length;
  const totalBuildings = sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0);
  const totalDuration = sessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  
  return {
    totalSessions: total,
    activeSessions: active,
    completedSessions: completed,
    totalBuildings,
    totalDurationMinutes: totalDuration,
    averageBuildingsPerSession: completed > 0 ? Math.round(totalBuildings / completed) : 0,
    averageDurationMinutes: completed > 0 ? Math.round(totalDuration / completed) : 0
  };
}

function getTimeKey(date, groupBy) {
  const d = new Date(date);
  
  switch (groupBy) {
    case 'day':
      return d.toISOString().split('T')[0];
    case 'week':
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      return weekStart.toISOString().split('T')[0];
    case 'month':
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    default:
      return d.toISOString().split('T')[0];
  }
}

function calculateProductivityScore(supervisor) {
  // Weighted score: buildings (50%), sessions (30%), duration efficiency (20%)
  const buildingsScore = supervisor.totalBuildings;
  const sessionsScore = supervisor.totalSessions * 2;
  const efficiencyScore = supervisor.averageBuildingsPerSession * 5;
  
  return buildingsScore + sessionsScore + efficiencyScore;
}

async function exportCSV(sessions, res) {
  const data = sessions.map(session => ({
    'Session ID': session._id.toString(),
    'Lot Code': session.lotCode,
    'Supervisor': session.userId.fullName || session.userId.name,
    'Start Time': session.startTime,
    'End Time': session.endTime || 'Active',
    'Duration (minutes)': session.durationMinutes || 0,
    'Buildings Enumerated': session.buildingsEnumerated || 0,
    'Status': session.isActive ? 'Active' : 'Completed'
  }));
  
  const parser = new Parser();
  const csv = parser.parse(data);
  
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.csv');
  res.send(csv);
}

async function exportExcel(sessions, res) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Session Analytics');
  
  // Headers
  worksheet.columns = [
    { header: 'Session ID', key: 'sessionId', width: 25 },
    { header: 'Lot Code', key: 'lotCode', width: 15 },
    { header: 'Supervisor', key: 'supervisor', width: 25 },
    { header: 'Start Time', key: 'startTime', width: 20 },
    { header: 'End Time', key: 'endTime', width: 20 },
    { header: 'Duration (min)', key: 'duration', width: 15 },
    { header: 'Buildings', key: 'buildings', width: 12 },
    { header: 'Status', key: 'status', width: 12 }
  ];
  
  // Data
  sessions.forEach(session => {
    worksheet.addRow({
      sessionId: session._id.toString(),
      lotCode: session.lotCode,
      supervisor: session.userId.fullName || session.userId.name,
      startTime: session.startTime,
      endTime: session.endTime || 'Active',
      duration: session.durationMinutes || 0,
      buildings: session.buildingsEnumerated || 0,
      status: session.isActive ? 'Active' : 'Completed'
    });
  });
  
  // Style header row
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4CAF50' }
  };
  
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.xlsx');
  
  await workbook.xlsx.write(res);
  res.end();
}

async function exportPDF(sessions, res) {
  const doc = new PDFDocument();
  
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename=session-analytics.pdf');
  
  doc.pipe(res);
  
  // Title
  doc.fontSize(20).text('Session Analytics Report', { align: 'center' });
  doc.moveDown();
  
  // Summary
  const total = sessions.length;
  const active = sessions.filter(s => s.isActive).length;
  const completed = sessions.filter(s => !s.isActive).length;
  const totalBuildings = sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0);
  
  doc.fontSize(14).text('Summary', { underline: true });
  doc.fontSize(12);
  doc.text(`Total Sessions: ${total}`);
  doc.text(`Active Sessions: ${active}`);
  doc.text(`Completed Sessions: ${completed}`);
  doc.text(`Total Buildings Enumerated: ${totalBuildings}`);
  doc.moveDown();
  
  // Session list (first 50)
  doc.fontSize(14).text('Recent Sessions', { underline: true });
  doc.fontSize(10);
  
  sessions.slice(0, 50).forEach((session, index) => {
    doc.text(
      `${index + 1}. ${session.lotCode} - ${session.userId.fullName || session.userId.name} - ${session.buildingsEnumerated || 0} buildings`
    );
  });
  
  doc.end();
}

export default router;
